//! Name lookups for Apple's libraries that put reachable addresses first.
//!
//! Apple's HTTP stack connects to the first address a lookup returns and gives up after about
//! ten seconds. CDN hosts such as play.itunes.apple.com (Akamai) are sometimes handed out with
//! edge addresses that do not accept connections from a given network. Every key request
//! then fails ("Invalid CKC") and sign-in restores stall, while a browser, which tries the
//! next address, works.
//!
//! [`getaddrinfo`] replaces the lookup Apple's libraries import. It resolves with the system
//! resolver, probes the addresses with parallel TCP connects, and returns the ones that
//! answered first. When none answer, it asks public resolvers (1.1.1.1, 8.8.8.8) for the
//! host's other edges and probes those. Verdicts are cached for a few minutes, so the probe
//! cost is paid once per host. Playback rechecks cached candidates on every lookup,
//! since Apple can keep using a dead address for an entire key request.
//!
//! The lists use Bionic's `struct addrinfo`, whose `ai_canonname` comes before `ai_addr`
//! (glibc's is the other way round), and Bionic's flag and error values.

use crate::lock;
use std::collections::HashMap;
use std::ffi::{CStr, c_char, c_int};
use std::mem::{size_of, zeroed};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::ptr;
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Bionic's `struct addrinfo` (LP64).
#[repr(C)]
pub struct AddrInfo {
    ai_flags: c_int,
    ai_family: c_int,
    ai_socktype: c_int,
    ai_protocol: c_int,
    ai_addrlen: u32,
    ai_canonname: *mut c_char,
    ai_addr: *mut libc::sockaddr,
    ai_next: *mut AddrInfo,
}

/// How long a probe waits for connects, and for stragglers once one answered.
const PROBE_WAIT: Duration = Duration::from_millis(1500);
const PROBE_GRACE: Duration = Duration::from_millis(50);
/// Tighter grace when re-checking playback candidates that already have cached good edges.
const RECHECK_GRACE: Duration = Duration::from_millis(25);
/// How long a host's probe verdict is reused.
const VERDICT_TTL: Duration = Duration::from_secs(300);
const PUBLIC_RESOLVERS: [Ipv4Addr; 2] = [Ipv4Addr::new(1, 1, 1, 1), Ipv4Addr::new(8, 8, 8, 8)];
const PUBLIC_WAIT: Duration = Duration::from_millis(800);
const PUBLIC_GRACE: Duration = Duration::from_millis(50);

/// Bionic `AI_*` flags and their glibc values.
const FLAGS: [(c_int, c_int); 7] = [
    (0x1, libc::AI_PASSIVE),
    (0x2, libc::AI_CANONNAME),
    (0x4, libc::AI_NUMERICHOST),
    (0x8, libc::AI_NUMERICSERV),
    (0x100, libc::AI_ALL),
    (0x400, libc::AI_ADDRCONFIG),
    (0x800, libc::AI_V4MAPPED),
];
const BIONIC_EAI_AGAIN: c_int = 2;
const BIONIC_EAI_MEMORY: c_int = 6;
const BIONIC_EAI_NONAME: c_int = 8;
const BIONIC_EAI_SYSTEM: c_int = 11;

fn bionic_error(glibc: c_int) -> c_int {
    match glibc {
        -9 => 1, // glibc EAI_ADDRFAMILY (not in the libc crate)
        libc::EAI_AGAIN => BIONIC_EAI_AGAIN,
        libc::EAI_BADFLAGS => 3,
        libc::EAI_FAIL => 4,
        libc::EAI_FAMILY => 5,
        libc::EAI_MEMORY => BIONIC_EAI_MEMORY,
        libc::EAI_NODATA => 7,
        libc::EAI_NONAME => BIONIC_EAI_NONAME,
        libc::EAI_SERVICE => 9,
        libc::EAI_SOCKTYPE => 10,
        libc::EAI_OVERFLOW => 14,
        _ => BIONIC_EAI_SYSTEM,
    }
}

/// One resolved address.
#[derive(Clone)]
struct Entry {
    family: c_int,
    socktype: c_int,
    protocol: c_int,
    addr: SocketAddr,
}

struct Verdict {
    at: Instant,
    /// Reachable addresses, best first; may include public-resolver ones.
    good: Vec<IpAddr>,
    dead: Vec<IpAddr>,
}

static VERDICTS: Mutex<Option<HashMap<String, Verdict>>> = Mutex::new(None);

/// A failed key request can mean a previously reachable edge stopped answering.
/// Probe again on the next lookup, even if the five-minute verdict is fresh.
pub(super) fn invalidate_reachability() {
    *lock(&VERDICTS) = None;
}

/// `getaddrinfo` for Apple's libraries.
///
/// # Safety
/// The arguments are those of `getaddrinfo(3)` with Bionic's `struct addrinfo`.
pub unsafe extern "C" fn getaddrinfo(
    node: *const c_char,
    service: *const c_char,
    hints: *const AddrInfo,
    res: *mut *mut AddrInfo,
) -> c_int {
    if res.is_null() {
        return BIONIC_EAI_SYSTEM;
    }
    let run = std::panic::AssertUnwindSafe(|| {
        // SAFETY: forwarded from the caller.
        let entries = match unsafe { resolve(node, service, hints) } {
            Ok(entries) => entries,
            Err(code) => return code,
        };
        let host = (!node.is_null()).then(|| {
            // SAFETY: a NUL-terminated host name.
            unsafe { CStr::from_ptr(node) }
                .to_string_lossy()
                .into_owned()
        });
        let entries = match host {
            Some(host) => reorder(&host, entries),
            None => entries,
        };
        if entries.is_empty() {
            return BIONIC_EAI_AGAIN;
        }
        let flags = if hints.is_null() {
            0
        } else {
            // SAFETY: the caller's hints, read only.
            unsafe { (*hints).ai_flags }
        };
        let canon = flags & 0x2 != 0;
        // SAFETY: `res` is the caller's out pointer; node is NULL or NUL-terminated.
        unsafe { build(&entries, canon.then_some(node), res) }
    });
    std::panic::catch_unwind(run).unwrap_or(BIONIC_EAI_SYSTEM)
}

/// Frees a list from [`getaddrinfo`]. Each node is one allocation with its address and
/// name inside it.
///
/// # Safety
/// `ai` is NULL or a list [`getaddrinfo`] returned.
pub unsafe extern "C" fn freeaddrinfo(mut ai: *mut AddrInfo) {
    while !ai.is_null() {
        // SAFETY: a node this module allocated with calloc.
        let next = unsafe { (*ai).ai_next };
        // SAFETY: the node's one calloc block, read above and not used again.
        unsafe { libc::free(ai.cast()) };
        ai = next;
    }
}

/// The system resolver's answer, with Bionic hints translated.
///
/// # Safety
/// As for [`getaddrinfo`].
unsafe fn resolve(
    node: *const c_char,
    service: *const c_char,
    hints: *const AddrInfo,
) -> Result<Vec<Entry>, c_int> {
    // SAFETY: zeroed is a valid empty glibc addrinfo.
    let mut want: libc::addrinfo = unsafe { zeroed() };
    if !hints.is_null() {
        // SAFETY: the caller's hints, read only.
        let h = unsafe { &*hints };
        want.ai_flags = FLAGS
            .iter()
            .filter(|(bionic, _)| h.ai_flags & bionic != 0)
            .fold(0, |f, (_, glibc)| f | glibc);
        want.ai_family = h.ai_family;
        want.ai_socktype = h.ai_socktype;
        want.ai_protocol = h.ai_protocol;
    }
    let mut list: *mut libc::addrinfo = ptr::null_mut();
    let hint_ptr = if hints.is_null() { ptr::null() } else { &want };
    // SAFETY: NULL or NUL-terminated strings from the caller, valid hints, an out pointer.
    let rc = unsafe { libc::getaddrinfo(node, service, hint_ptr, &mut list) };
    if rc != 0 {
        return Err(bionic_error(rc));
    }
    let mut entries = Vec::new();
    let mut at = list;
    while !at.is_null() {
        // SAFETY: a node of the list glibc returned.
        let ai = unsafe { &*at };
        // SAFETY: ai_addr holds ai_addrlen bytes of the family's sockaddr.
        if let Some(addr) = unsafe { socket_addr(ai.ai_addr, ai.ai_addrlen) } {
            entries.push(Entry {
                family: ai.ai_family,
                socktype: ai.ai_socktype,
                protocol: ai.ai_protocol,
                addr,
            });
        }
        at = ai.ai_next;
    }
    // SAFETY: the list glibc returned, freed once.
    unsafe { libc::freeaddrinfo(list) };
    if entries.is_empty() {
        return Err(BIONIC_EAI_NONAME);
    }
    Ok(entries)
}

/// # Safety
/// `sa` points at `len` bytes of a sockaddr.
unsafe fn socket_addr(sa: *const libc::sockaddr, len: libc::socklen_t) -> Option<SocketAddr> {
    if sa.is_null() {
        return None;
    }
    // SAFETY: the family field starts every sockaddr.
    match c_int::from(unsafe { (*sa).sa_family }) {
        libc::AF_INET if len as usize >= size_of::<libc::sockaddr_in>() => {
            // SAFETY: an AF_INET sockaddr of the right size.
            let v4 = unsafe { &*sa.cast::<libc::sockaddr_in>() };
            let ip = Ipv4Addr::from(u32::from_be(v4.sin_addr.s_addr));
            Some(SocketAddr::new(ip.into(), u16::from_be(v4.sin_port)))
        }
        libc::AF_INET6 if len as usize >= size_of::<libc::sockaddr_in6>() => {
            // SAFETY: an AF_INET6 sockaddr of the right size.
            let v6 = unsafe { &*sa.cast::<libc::sockaddr_in6>() };
            let ip = std::net::Ipv6Addr::from(v6.sin6_addr.s6_addr);
            Some(SocketAddr::new(ip.into(), u16::from_be(v6.sin6_port)))
        }
        _ => None,
    }
}

/// Reachable addresses first, unreachable ones last. Only host names of stream lookups are
/// probed; numeric hosts and datagram lookups pass through.
fn reorder(host: &str, mut entries: Vec<Entry>) -> Vec<Entry> {
    let streams = entries
        .iter()
        .any(|e| e.socktype == libc::SOCK_STREAM || e.socktype == 0);
    if host.parse::<IpAddr>().is_ok() || !streams {
        return entries;
    }
    let port = entries
        .iter()
        .map(|e| e.addr.port())
        .find(|&p| p != 0)
        .unwrap_or(443);
    let playback = host
        .trim_end_matches('.')
        .eq_ignore_ascii_case("play.itunes.apple.com");
    let (good, dead) = verdict(host, port, &entries, playback);
    // Cached or public alternatives must match the caller's address family
    // and service, even when we probed a default port for a host-only lookup.
    let orig_len = entries.len();
    for &ip in &good {
        let orig = &entries[..orig_len];
        if !orig.iter().any(|e| e.addr.ip() == ip)
            && let Some(t) = orig.iter().find(|e| e.addr.is_ipv4() == ip.is_ipv4())
        {
            entries.push(Entry {
                addr: SocketAddr::new(ip, t.addr.port()),
                ..t.clone()
            });
        }
    }
    // Returning a dead address (even last) lets the native client stall for
    // ten seconds. A temporary lookup error lets the key retry start sooner.
    if playback {
        entries.retain(|e| good.contains(&e.addr.ip()));
    }
    entries.sort_by_key(|e| {
        let ip = e.addr.ip();
        good.iter()
            .position(|&g| g == ip)
            .unwrap_or_else(|| usize::MAX - usize::from(!dead.contains(&ip)))
    });
    entries
}

/// (good, dead) for `host`, probed now or reused from the cache.
fn verdict(host: &str, port: u16, entries: &[Entry], playback: bool) -> (Vec<IpAddr>, Vec<IpAddr>) {
    let mut ips = Vec::with_capacity(entries.len() + 2);
    let mut had_cached = false;
    {
        let cache = lock(&VERDICTS);
        if let Some(v) = cache.as_ref().and_then(|c| c.get(host))
            && v.at.elapsed() < VERDICT_TTL
        {
            if !playback {
                return (v.good.clone(), v.dead.clone());
            }
            // Race known alternatives alongside the current system addresses.
            for &ip in &v.good {
                if entries.iter().any(|e| e.addr.is_ipv4() == ip.is_ipv4()) {
                    ips.push(ip);
                    had_cached = true;
                }
            }
        }
    }

    for e in entries {
        if !ips.contains(&e.addr.ip()) {
            ips.push(e.addr.ip());
        }
    }
    let (grace, stop_after) = if playback && had_cached {
        (RECHECK_GRACE, Some(2))
    } else {
        (PROBE_GRACE, None)
    };
    let (mut good, mut dead) = probe(&ips, port, grace, stop_after);
    if good.is_empty() && entries.iter().any(|e| e.family == libc::AF_INET) {
        let more: Vec<IpAddr> = public_lookup(host)
            .into_iter()
            .map(IpAddr::V4)
            .filter(|ip| !ips.contains(ip))
            .collect();
        if !more.is_empty() {
            let (g, d) = probe(&more, port, PROBE_GRACE, None);
            good = g;
            dead.extend(d);
        }
        if good.is_empty() {
            log::warn!("{host}: no address accepts connections on port {port}");
        } else {
            log::info!(
                "{host}: the system resolver's addresses are unreachable; using {} from a public resolver",
                good[0]
            );
        }
    } else if !dead.is_empty() && !good.is_empty() {
        log::info!("{host}: {dead:?} unreachable; using {}", good[0]);
    }
    let mut cache = lock(&VERDICTS);
    cache.get_or_insert_with(HashMap::new).insert(
        host.to_owned(),
        Verdict {
            at: Instant::now(),
            good: good.clone(),
            dead: dead.clone(),
        },
    );
    (good, dead)
}

fn remaining(deadline: Instant) -> Option<Duration> {
    deadline
        .checked_duration_since(Instant::now())
        .filter(|d| !d.is_zero())
}

/// Connects to every address at once. Returns those that connected, fastest first, and
/// those that refused or timed out. Waits [`PROBE_WAIT`] at most, and `grace` for
/// stragglers once one connected (stopping early if `stop_after` reachable IPs are found).
fn probe(
    ips: &[IpAddr],
    port: u16,
    grace: Duration,
    stop_after: Option<usize>,
) -> (Vec<IpAddr>, Vec<IpAddr>) {
    let mut pending: Vec<(IpAddr, c_int)> = Vec::with_capacity(ips.len());
    let (mut good, mut dead) = (Vec::new(), Vec::new());
    for &ip in ips {
        match start_connect(SocketAddr::new(ip, port)) {
            Some(fd) => pending.push((ip, fd)),
            None => dead.push(ip),
        }
    }
    let mut fds: Vec<libc::pollfd> = Vec::with_capacity(pending.len());
    let mut deadline = Instant::now() + PROBE_WAIT;
    while !pending.is_empty() {
        let Some(left) = remaining(deadline) else {
            break;
        };
        fds.clear();
        fds.extend(pending.iter().map(|&(_, fd)| libc::pollfd {
            fd,
            events: libc::POLLOUT,
            revents: 0,
        }));
        let wait = left.as_millis().min(c_int::MAX as u128) as c_int;
        // SAFETY: `fds` is a valid contiguous array of `fds.len()` pollfds for the call.
        let n = unsafe { libc::poll(fds.as_mut_ptr(), fds.len() as libc::nfds_t, wait) };
        if n <= 0 {
            break;
        }
        let mut keep = 0;
        for i in 0..pending.len() {
            let (ip, fd) = pending[i];
            if fds[i].revents == 0 {
                pending[keep] = (ip, fd);
                keep += 1;
                continue;
            }
            let mut err: c_int = 0;
            let mut len = size_of::<c_int>() as libc::socklen_t;
            // SAFETY: a socket of ours and an int-sized out buffer.
            unsafe {
                libc::getsockopt(
                    fd,
                    libc::SOL_SOCKET,
                    libc::SO_ERROR,
                    (&raw mut err).cast(),
                    &mut len,
                );
                libc::close(fd);
            }
            if err == 0 {
                if good.is_empty() {
                    deadline = deadline.min(Instant::now() + grace);
                }
                good.push(ip);
            } else {
                dead.push(ip);
            }
        }
        pending.truncate(keep);
        if stop_after.is_some_and(|n| good.len() >= n) {
            break;
        }
    }
    for (ip, fd) in pending {
        // SAFETY: a socket of ours, closed once.
        unsafe { libc::close(fd) };
        dead.push(ip);
    }
    (good, dead)
}

/// Writes `addr` as a `sockaddr_in` or `sockaddr_in6` into zeroed storage at `dst` and
/// returns its byte length.
///
/// # Safety
/// `dst` points to at least `size_of::<libc::sockaddr_in>()` (IPv4) or
/// `size_of::<libc::sockaddr_in6>()` (IPv6) properly aligned zeroed writable bytes.
unsafe fn write_sockaddr(addr: SocketAddr, dst: *mut u8) -> usize {
    match addr {
        SocketAddr::V4(a) => {
            // SAFETY: caller guarantees `dst` is aligned and sized for sockaddr_in.
            let sin = unsafe { &mut *dst.cast::<libc::sockaddr_in>() };
            sin.sin_family = libc::AF_INET as libc::sa_family_t;
            sin.sin_port = a.port().to_be();
            sin.sin_addr.s_addr = u32::from(*a.ip()).to_be();
            size_of::<libc::sockaddr_in>()
        }
        SocketAddr::V6(a) => {
            // SAFETY: caller guarantees `dst` is aligned and sized for sockaddr_in6.
            let sin6 = unsafe { &mut *dst.cast::<libc::sockaddr_in6>() };
            sin6.sin6_family = libc::AF_INET6 as libc::sa_family_t;
            sin6.sin6_port = a.port().to_be();
            sin6.sin6_addr.s6_addr = a.ip().octets();
            sin6.sin6_scope_id = a.scope_id();
            size_of::<libc::sockaddr_in6>()
        }
    }
}

/// A non-blocking socket with a connect to `addr` in progress, or None.
fn start_connect(addr: SocketAddr) -> Option<c_int> {
    let family = if addr.is_ipv4() {
        libc::AF_INET
    } else {
        libc::AF_INET6
    };
    let flags = libc::SOCK_STREAM | libc::SOCK_NONBLOCK | libc::SOCK_CLOEXEC;
    // SAFETY: plain socket creation.
    let fd = unsafe { libc::socket(family, flags, 0) };
    if fd < 0 {
        return None;
    }
    // SAFETY: zeroed sockaddr_storage, aligned and large enough for both v4 and v6.
    let mut storage: libc::sockaddr_storage = unsafe { zeroed() };
    // SAFETY: sockaddr_storage is zeroed, aligned, and >= sockaddr_in6.
    let len = unsafe { write_sockaddr(addr, (&raw mut storage).cast()) };
    // SAFETY: our socket and a sockaddr of `len` bytes.
    let rc = unsafe { libc::connect(fd, (&raw const storage).cast(), len as libc::socklen_t) };
    let in_progress =
        rc == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EINPROGRESS);
    if in_progress {
        Some(fd)
    } else {
        // SAFETY: our socket, closed once.
        unsafe { libc::close(fd) };
        None
    }
}

/// IPv4 addresses for `host` from public resolvers in parallel, over plain DNS.
fn public_lookup(host: &str) -> Vec<Ipv4Addr> {
    let Some(query) = dns_query(host) else {
        return Vec::new();
    };
    let Ok(socket) = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)) else {
        return Vec::new();
    };
    let mut sent = 0usize;
    for server in PUBLIC_RESOLVERS {
        if socket.send_to(&query, (server, 53)).is_ok() {
            sent += 1;
        }
    }
    if sent == 0 {
        return Vec::new();
    }
    let mut out = Vec::new();
    let mut buf = [0u8; 1500];
    let mut deadline = Instant::now() + PUBLIC_WAIT;
    for _ in 0..sent {
        let Some(left) = remaining(deadline) else {
            break;
        };
        let _ = socket.set_read_timeout(Some(left));
        let Ok((n, _)) = socket.recv_from(&mut buf) else {
            break;
        };
        for ip in dns_answers(&buf[..n], &query[..2]) {
            if !out.contains(&ip) {
                out.push(ip);
            }
        }
        if !out.is_empty() {
            deadline = deadline.min(Instant::now() + PUBLIC_GRACE);
        }
    }
    out
}

/// A recursive A query for `host`.
fn dns_query(host: &str) -> Option<Vec<u8>> {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.subsec_nanos());
    let id = (nanos as u16) ^ (std::process::id() as u16);
    let mut q = Vec::with_capacity(32 + host.len());
    q.extend_from_slice(&id.to_be_bytes());
    q.extend_from_slice(&[0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0]);
    for label in host.trim_end_matches('.').split('.') {
        if label.is_empty() || label.len() > 63 {
            return None;
        }
        q.push(label.len() as u8);
        q.extend_from_slice(label.as_bytes());
    }
    q.push(0);
    q.extend_from_slice(&[0, 1, 0, 1]);
    Some(q)
}

/// The A records in a DNS response whose id is `id`.
fn dns_answers(msg: &[u8], id: &[u8]) -> Vec<Ipv4Addr> {
    let mut out = Vec::new();
    if msg.len() < 12 || &msg[..2] != id {
        return out;
    }
    let questions = u16::from_be_bytes([msg[4], msg[5]]) as usize;
    let answers = u16::from_be_bytes([msg[6], msg[7]]) as usize;
    let mut at = 12;
    let skip_name = |mut at: usize| -> Option<usize> {
        loop {
            let len = *msg.get(at)? as usize;
            if len == 0 {
                return Some(at + 1);
            }
            if len & 0xC0 == 0xC0 {
                return Some(at + 2);
            }
            at += 1 + len;
        }
    };
    for _ in 0..questions {
        match skip_name(at) {
            Some(next) => at = next + 4,
            None => return out,
        }
    }
    for _ in 0..answers {
        let Some(next) = skip_name(at) else {
            return out;
        };
        let Some(fixed) = msg.get(next..next + 10) else {
            return out;
        };
        let kind = u16::from_be_bytes([fixed[0], fixed[1]]);
        let len = u16::from_be_bytes([fixed[8], fixed[9]]) as usize;
        let data = next + 10;
        if kind == 1
            && len == 4
            && let Some(ip) = msg.get(data..data + 4)
        {
            out.push(Ipv4Addr::new(ip[0], ip[1], ip[2], ip[3]));
        }
        at = data + len;
    }
    out
}

/// Builds the Bionic list for `entries`; `canon` names the first node when asked.
///
/// # Safety
/// `res` is a valid out pointer; `canon` is NULL or a NUL-terminated name.
unsafe fn build(entries: &[Entry], canon: Option<*const c_char>, res: *mut *mut AddrInfo) -> c_int {
    let mut head: *mut AddrInfo = ptr::null_mut();
    let mut tail: *mut AddrInfo = ptr::null_mut();
    for (i, e) in entries.iter().enumerate() {
        let name = match canon {
            // SAFETY: a NUL-terminated name.
            Some(n) if i == 0 && !n.is_null() => unsafe { CStr::from_ptr(n) }.to_bytes_with_nul(),
            _ => &[],
        };
        let addr_len = if e.addr.is_ipv4() {
            size_of::<libc::sockaddr_in>()
        } else {
            size_of::<libc::sockaddr_in6>()
        };
        let node_len = size_of::<AddrInfo>();
        // SAFETY: one zeroed block for the node, its sockaddr and its name.
        let block = unsafe { libc::calloc(1, node_len + addr_len + name.len()) }.cast::<u8>();
        if block.is_null() {
            // SAFETY: the nodes built so far.
            unsafe { freeaddrinfo(head) };
            return BIONIC_EAI_MEMORY;
        }
        let node = block.cast::<AddrInfo>();
        // SAFETY: the block holds the node, then addr_len aligned zeroed bytes, then the name.
        unsafe {
            let sa = block.add(node_len);
            write_sockaddr(e.addr, sa);
            let canonname = if name.is_empty() {
                ptr::null_mut()
            } else {
                let at = sa.add(addr_len);
                ptr::copy_nonoverlapping(name.as_ptr(), at, name.len());
                at.cast()
            };
            node.write(AddrInfo {
                ai_flags: 0,
                ai_family: e.family,
                ai_socktype: e.socktype,
                ai_protocol: e.protocol,
                ai_addrlen: addr_len as u32,
                ai_canonname: canonname,
                ai_addr: sa.cast(),
                ai_next: ptr::null_mut(),
            });
            if tail.is_null() {
                head = node;
            } else {
                (*tail).ai_next = node;
            }
        }
        tail = node;
    }
    // SAFETY: the caller's out pointer.
    unsafe { *res = head };
    0
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::mem::offset_of;
    use std::net::TcpListener;

    fn tcp_entry(addr: SocketAddr) -> Entry {
        Entry {
            family: if addr.is_ipv4() {
                libc::AF_INET
            } else {
                libc::AF_INET6
            },
            socktype: libc::SOCK_STREAM,
            protocol: libc::IPPROTO_TCP,
            addr,
        }
    }

    #[test]
    fn playback_drops_dead_edges_even_with_a_fresh_verdict() {
        let first = TcpListener::bind("127.0.0.1:0").unwrap();
        let a = first.local_addr().unwrap();
        let b = SocketAddr::new(Ipv4Addr::new(127, 0, 0, 2).into(), a.port());
        let lookup = || {
            reorder("play.itunes.apple.com", [a, b].map(tcp_entry).to_vec())
                .into_iter()
                .map(|e| e.addr)
                .collect::<Vec<_>>()
        };
        assert_eq!(lookup()[0], a);
        let _second = TcpListener::bind(b).unwrap();
        drop(first);
        assert_eq!(lookup(), vec![b]);
    }

    #[test]
    fn playback_never_returns_a_dead_only_list() {
        let Ok(socket) = TcpListener::bind("[::1]:0") else {
            return;
        };
        let addr = socket.local_addr().unwrap();
        drop(socket);
        assert!(reorder("PLAY.ITUNES.APPLE.COM.", vec![tcp_entry(addr)]).is_empty());
    }

    #[test]
    fn retry_reprobes_when_the_working_address_changes() {
        let first = TcpListener::bind("127.0.0.1:0").unwrap();
        let a = first.local_addr().unwrap();
        let b = SocketAddr::new(Ipv4Addr::new(127, 0, 0, 2).into(), a.port());
        let entries = [a, b].map(tcp_entry);
        let preferred = || reorder("edge.test", entries.to_vec())[0].addr;
        assert_eq!(preferred(), a);
        let _second = TcpListener::bind(b).unwrap();
        drop(first);
        assert_eq!(preferred(), a, "the old verdict is still cached");
        invalidate_reachability();
        assert_eq!(preferred(), b);
    }

    #[test]
    fn addrinfo_matches_bionic() {
        assert_eq!(offset_of!(AddrInfo, ai_addrlen), 16);
        assert_eq!(offset_of!(AddrInfo, ai_canonname), 24);
        assert_eq!(offset_of!(AddrInfo, ai_addr), 32);
        assert_eq!(offset_of!(AddrInfo, ai_next), 40);
        assert_eq!(size_of::<AddrInfo>(), 48);
    }

    #[test]
    fn parses_a_records_after_a_cname() {
        let query = dns_query("play.example.com").unwrap();
        let mut msg = query.clone();
        msg[2] = 0x81;
        msg[3] = 0x80;
        msg[7] = 2;
        msg.extend_from_slice(&[0xC0, 12, 0, 5, 0, 1, 0, 0, 0, 60, 0, 2, 0xC0, 12]);
        msg.extend_from_slice(&[0xC0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 23, 212, 5, 153]);
        assert_eq!(
            dns_answers(&msg, &query[..2]),
            vec![Ipv4Addr::new(23, 212, 5, 153)]
        );
    }

    #[test]
    fn numeric_lookups_round_trip_through_the_bionic_list() {
        let mut list: *mut AddrInfo = ptr::null_mut();
        // SAFETY: zeroed AddrInfo is valid hints storage.
        let mut hints: AddrInfo = unsafe { zeroed() };
        hints.ai_flags = 0x4; // AI_NUMERICHOST
        hints.ai_family = libc::AF_INET;
        hints.ai_socktype = libc::SOCK_STREAM;
        // SAFETY: valid strings, hints and out pointer.
        let rc = unsafe { getaddrinfo(c"127.0.0.1".as_ptr(), c"443".as_ptr(), &hints, &mut list) };
        assert_eq!(rc, 0);
        assert!(!list.is_null());
        // SAFETY: the list just returned.
        let addr = unsafe { socket_addr((*list).ai_addr, (*list).ai_addrlen) }.unwrap();
        assert_eq!(addr, "127.0.0.1:443".parse().unwrap());
        // SAFETY: freed once.
        unsafe { freeaddrinfo(list) };
    }
}
