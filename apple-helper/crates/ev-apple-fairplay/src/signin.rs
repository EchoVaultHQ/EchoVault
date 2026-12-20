//! Sign-in helpers: the held password, failure classification, the attempt limiter and
//! verification-code digits.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// A string that is zeroed when dropped. Never logged (Debug is redacted).
#[derive(Clone, Default)]
pub(crate) struct Secret(String);

impl Secret {
    pub(crate) fn new(s: &str) -> Secret {
        Secret(s.to_owned())
    }

    pub(crate) fn expose(&self) -> &str {
        &self.0
    }
}

impl Drop for Secret {
    fn drop(&mut self) {
        let mut bytes = std::mem::take(&mut self.0).into_bytes();
        zero(&mut bytes);
    }
}

impl std::fmt::Debug for Secret {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("<redacted>")
    }
}

/// Overwrites a buffer that held a secret, in a way the optimizer keeps.
pub(crate) fn zero(bytes: &mut [u8]) {
    for b in bytes.iter_mut() {
        // SAFETY: `b` is a valid, exclusive reference into the slice.
        unsafe { std::ptr::write_volatile(b, 0) };
    }
    std::sync::atomic::compiler_fence(std::sync::atomic::Ordering::SeqCst);
}

/// An Apple ID and password for one sign-in. Held only while a sign-in
/// runs and, after a rejected or expired code, for the resend window.
#[derive(Clone, Debug)]
pub(crate) struct Login {
    pub(crate) email: Secret,
    pub(crate) password: Secret,
}

/// The digits of a typed code: "123 456", "123-456" and a pasted code with a newline all
/// reach Apple as "123456".
pub(crate) fn verification_digits(code: &str) -> String {
    code.chars().filter(char::is_ascii_digit).collect()
}

/// What kind of failure ended a sign-in; decides the message and whether it counts.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum FailureKind {
    InvalidCredentials,
    Locked,
    Terms,
    NotStoreAccount,
    Timeout,
    Setup,
    Unknown,
    /// Stays on the verification-code step; not counted toward the sign-in pause.
    CodeRejected,
    /// Stays on the verification-code step; not counted toward the sign-in pause.
    CodeExpired,
}

/// Why a sign-in failed, as the app shows it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Failure {
    pub(crate) kind: FailureKind,
    /// Fit to show the user as is.
    pub(crate) message: String,
}

impl Failure {
    pub(crate) fn new(kind: FailureKind, message: &str) -> Failure {
        Failure {
            kind,
            message: message.to_owned(),
        }
    }
}

/// `Error::Setup`'s display prefix.
pub(crate) const SETUP_PREFIX: &str = "FairPlay setup: ";

/// Classifies Apple's own wording (from hybris_last_error) or this crate's
/// error text, matched on words because Apple's numeric codes are not readable.
pub(crate) fn classify(raw: &str) -> Failure {
    const RULES: &[(&[&str], FailureKind, &str)] = &[
        (
            &[
                "forgot your password",
                "more than once",
                "too many",
                "locked",
                "disabled",
                "temporarily",
            ],
            FailureKind::Locked,
            "Apple has blocked sign-ins for now after several wrong attempts. Wait a while, or reset your password, then try again.",
        ),
        (
            &["terms", "agree"],
            FailureKind::Terms,
            "Apple needs you to accept its terms before this account can sign in. Accept them at account.apple.com, then try again.",
        ),
        (
            &[
                "not yet been used",
                "has not been used",
                "never been used",
                "itunes store",
                "not been set up",
            ],
            FailureKind::NotStoreAccount,
            "This Apple Account has not been used with Apple Music yet. Open music.apple.com, sign in once to set it up, then try again.",
        ),
        (
            &[
                "check the account information",
                "incorrect",
                "invalid",
                "wrong password",
                "verification failed",
            ],
            FailureKind::InvalidCredentials,
            "Apple did not accept that email and password. Check them and try again.",
        ),
        (
            &["timed out", "deadline exceeded", "did not answer"],
            FailureKind::Timeout,
            "Apple did not answer in time. Check your connection and try again.",
        ),
    ];

    let raw = raw.strip_prefix("authenticate: ").unwrap_or(raw);
    if let Some(i) = raw.find(SETUP_PREFIX) {
        return Failure::new(FailureKind::Setup, &raw[i + SETUP_PREFIX.len()..]);
    }
    let lower = raw.to_lowercase();
    for &(needles, kind, message) in RULES {
        if needles.iter().any(|s| lower.contains(s)) {
            return Failure::new(kind, message);
        }
    }
    Failure::new(FailureKind::Unknown, raw)
}

/// Whether a failure after a code was asked for stays on the code step: yes, unless
/// it is a real stop (locked account, terms, not a store account, broken install).
pub(crate) fn code_retryable(raw: &str) -> bool {
    !matches!(
        classify(raw).kind,
        FailureKind::Locked
            | FailureKind::Terms
            | FailureKind::NotStoreAccount
            | FailureKind::Setup
    )
}

// ── Attempt limiter ──────────────────────────────────────────────────────────
//
// Apple counts wrong passwords per account and answers "Forgot Your Password?" after two.
// Sign-ins pause for a while after repeated rejections, also across restarts. The state is
// a small file next to the session: {"failures":N,"last":UNIX,"until":UNIX}. A file this
// code cannot read (corrupt, or an older build's RFC 3339 times) reads as "not paused".

pub(crate) const PAUSE_FILE: &str = "signin-pause";
const MAX_WRONG_ATTEMPTS: u32 = 2;
const PAUSE_AFTER_WRONG: Duration = Duration::from_secs(15 * 60);
const PAUSE_AFTER_LOCKED: Duration = Duration::from_secs(30 * 60);
const WRONG_ATTEMPTS_EXPIRE: Duration = Duration::from_secs(24 * 60 * 60);

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct PauseState {
    failures: u32,
    last: u64,
    until: u64,
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

fn pause_path(base_dir: &Path) -> PathBuf {
    base_dir.join(PAUSE_FILE)
}

fn read_pause(base_dir: &Path) -> PauseState {
    let Ok(text) = fs::read_to_string(pause_path(base_dir)) else {
        return PauseState::default();
    };
    let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) else {
        return PauseState::default();
    };
    let u = |k| v.get(k).and_then(serde_json::Value::as_u64);
    match (u("failures"), u("last"), u("until")) {
        (Some(failures), Some(last), Some(until)) => PauseState {
            failures: u32::try_from(failures).unwrap_or(u32::MAX),
            last,
            until,
        },
        _ => PauseState::default(),
    }
}

/// How long sign-ins stay paused (None: not paused).
pub(crate) fn paused_for(base_dir: &Path) -> Option<Duration> {
    let until = read_pause(base_dir).until;
    let now = now_unix();
    (until > now).then(|| Duration::from_secs(until - now))
}

/// The refusal for a paused sign-in: how long it stays paused, what to do meanwhile, and the
/// seconds until a retry can work.
pub(crate) fn paused_message(left: Duration) -> String {
    let minutes = ((left.as_secs() + 30) / 60).max(1);
    let retry = left.as_secs() + 1;
    format!(
        "Sign-in is paused for {minutes} more minutes to protect your Apple Account from being locked. Reset your password at iforgot.apple.com if you are unsure of it. (retry after {retry}s)"
    )
}

/// Records how a sign-in ended. Only rejections count: a cancelled,
/// timed-out or broken-install sign-in says nothing about the password.
pub(crate) fn note_outcome(base_dir: &Path, success: bool, kind: Option<FailureKind>) {
    if success {
        let _ = fs::remove_file(pause_path(base_dir));
        return;
    }
    let Some(kind @ (FailureKind::InvalidCredentials | FailureKind::Locked)) = kind else {
        return;
    };
    let now = now_unix();
    let mut p = read_pause(base_dir);
    if now.saturating_sub(p.last) > WRONG_ATTEMPTS_EXPIRE.as_secs()
        || (p.until != 0 && now > p.until)
    {
        p = PauseState::default();
    }
    p.failures = p.failures.saturating_add(1);
    p.last = now;
    if kind == FailureKind::Locked {
        p.until = now + PAUSE_AFTER_LOCKED.as_secs();
    } else if p.failures >= MAX_WRONG_ATTEMPTS {
        p.until = now + PAUSE_AFTER_WRONG.as_secs();
    }
    let text = format!(
        "{{\"failures\":{},\"last\":{},\"until\":{}}}",
        p.failures, p.last, p.until
    );
    if let Err(e) = crate::session::write_private(&pause_path(base_dir), text.as_bytes()) {
        log::warn!("could not record the sign-in pause: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::TempDir;

    #[test]
    fn digits() {
        assert_eq!(verification_digits("123 456"), "123456");
        assert_eq!(verification_digits("123-456\n"), "123456");
        assert_eq!(verification_digits(""), "");
    }

    #[test]
    fn classifies_like_go() {
        for (input, want) in [
            (
                "Forgot Your Password?: It has been incorrectly entered more than once. Tap Get Password to retrieve or reset it.",
                FailureKind::Locked,
            ),
            (
                "authenticate: Check the account information you entered and try again.",
                FailureKind::InvalidCredentials,
            ),
            (
                "You must agree to the Terms and Conditions",
                FailureKind::Terms,
            ),
            (
                "This Apple Account has not yet been used with the iTunes Store",
                FailureKind::NotStoreAccount,
            ),
            (
                "sign-in timed out: context deadline exceeded",
                FailureKind::Timeout,
            ),
            ("Apple rejected the sign-in", FailureKind::Unknown),
        ] {
            assert_eq!(classify(input).kind, want, "{input}");
        }
        let setup = classify("FairPlay setup: the FairPlay libraries are not installed");
        assert_eq!(setup.kind, FailureKind::Setup);
        assert_eq!(setup.message, "the FairPlay libraries are not installed");
        assert_eq!(
            classify("Apple rejected the sign-in").message,
            "Apple rejected the sign-in"
        );
        assert!(code_retryable("Your code is wrong"));
        assert!(!code_retryable("Your account is locked"));
    }

    #[test]
    fn pause_after_repeated_rejections() {
        let t = TempDir::new("pause");
        let wrong = Some(FailureKind::InvalidCredentials);
        note_outcome(&t.0, false, Some(FailureKind::Unknown));
        note_outcome(&t.0, false, Some(FailureKind::Setup));
        note_outcome(&t.0, false, Some(FailureKind::CodeRejected));
        note_outcome(&t.0, false, wrong);
        assert_eq!(paused_for(&t.0), None, "paused after one wrong password");
        note_outcome(&t.0, false, wrong);
        let left = paused_for(&t.0).expect("paused after the second wrong password");
        assert!(left > Duration::from_secs(14 * 60) && left <= PAUSE_AFTER_WRONG);
        let msg = paused_message(left);
        assert!(
            msg.starts_with("Sign-in is paused for 15 more minutes"),
            "{msg}"
        );
        assert!(msg.ends_with("s)"), "{msg}");

        note_outcome(&t.0, true, None);
        assert_eq!(paused_for(&t.0), None, "success lifts the pause");
        note_outcome(&t.0, false, Some(FailureKind::Locked));
        assert!(paused_for(&t.0).unwrap() > PAUSE_AFTER_WRONG);

        // An older build's RFC 3339 times are not understood: not paused, like a bad file.
        fs::write(
            t.0.join(PAUSE_FILE),
            r#"{"failures":2,"last":"2026-01-01T00:00:00Z","until":"2099-01-01T00:00:00Z"}"#,
        )
        .unwrap();
        assert_eq!(paused_for(&t.0), None);
    }

    #[test]
    fn secrets_are_redacted() {
        let login = Login {
            email: Secret::new("a@b.c"),
            password: Secret::new("hunter2"),
        };
        let shown = format!("{login:?}");
        assert!(
            !shown.contains("hunter2") && !shown.contains("a@b.c"),
            "{shown}"
        );
        assert_eq!(login.password.expose(), "hunter2");
    }
}
