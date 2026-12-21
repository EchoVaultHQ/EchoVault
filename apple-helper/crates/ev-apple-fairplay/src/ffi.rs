//! The C-shaped API the session runs behind: [`crate::android`] fills it, tests mock it.

use std::ffi::{c_char, c_int, c_uint, c_ulong, c_void};

pub type AuthCallback = unsafe extern "C" fn(*const c_char, *mut c_char, c_int, *mut c_void);
pub type StateCallback = unsafe extern "C" fn(*const c_char, *mut c_void);

/// What `drm_init` is given.
#[repr(C)]
pub struct DrmConfig {
    pub base_directory: *const c_char,
    pub lib64_directory: *const c_char,
    pub username: *const c_char,
    pub password: *const c_char,
    pub device_info: *const c_char,
    pub offline_only: c_int,
    pub auth_callback: Option<AuthCallback>,
    pub auth_user_data: *mut c_void,
    pub state_callback: Option<StateCallback>,
    pub state_user_data: *mut c_void,
}

/// Returned by `hybris_backend_decrypt` when a lease refresh freed the key context.
pub const HYBRIS_ERR_STALE_CONTEXT: c_int = -2;

/// The entry points this crate calls.
pub struct Api {
    pub drm_init: unsafe extern "C" fn(*const DrmConfig) -> c_int,
    pub drm_shutdown: unsafe extern "C" fn(),
    pub hybris_backend_init:
        unsafe extern "C" fn(*const c_char, *const c_char, *const c_char) -> c_int,
    #[allow(clippy::type_complexity)]
    pub hybris_fairplay_init: unsafe extern "C" fn(
        *const c_char,
        *const c_char,
        *const c_char,
        *const c_char,
        *const c_char,
        Option<AuthCallback>,
        *mut c_void,
    ) -> c_int,
    pub hybris_last_error: unsafe extern "C" fn() -> *const c_char,
    pub hybris_open_kd_ctx_from_uri:
        unsafe extern "C" fn(*const c_char, *const c_char, *mut c_uint) -> *mut c_void,
    pub hybris_backend_decrypt: unsafe extern "C" fn(*mut c_void, c_uint, *mut u8, u32) -> c_int,
    pub hybris_get_m3u8: Option<unsafe extern "C" fn(c_ulong) -> *mut c_char>,
    pub hybris_free_string: Option<unsafe extern "C" fn(*mut c_char)>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::mem::{offset_of, size_of};

    /// x86_64/aarch64 LP64: five pointers, an int padded to 8, then four pointers.
    #[test]
    #[cfg(target_pointer_width = "64")]
    fn drm_config_matches_the_c_layout() {
        assert_eq!(offset_of!(DrmConfig, base_directory), 0);
        assert_eq!(offset_of!(DrmConfig, lib64_directory), 8);
        assert_eq!(offset_of!(DrmConfig, username), 16);
        assert_eq!(offset_of!(DrmConfig, password), 24);
        assert_eq!(offset_of!(DrmConfig, device_info), 32);
        assert_eq!(offset_of!(DrmConfig, offline_only), 40);
        assert_eq!(offset_of!(DrmConfig, auth_callback), 48);
        assert_eq!(offset_of!(DrmConfig, auth_user_data), 56);
        assert_eq!(offset_of!(DrmConfig, state_callback), 64);
        assert_eq!(offset_of!(DrmConfig, state_user_data), 72);
        assert_eq!(size_of::<DrmConfig>(), 80);
        assert_eq!(std::mem::align_of::<DrmConfig>(), 8);
        // A NULL callback is a null pointer, as C expects.
        assert_eq!(size_of::<Option<AuthCallback>>(), 8);
        assert_eq!(size_of::<Option<StateCallback>>(), 8);
    }
}
