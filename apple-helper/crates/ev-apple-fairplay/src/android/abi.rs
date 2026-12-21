//! The C++ objects Apple's libraries take and return, laid out as Android's libc++
//! (`std::__ndk1`, x86-64) lays them out. Apple's functions are called with the SysV ABI,
//! which is `extern "C"` on Linux x86-64.

use std::ffi::{CStr, c_int, c_void};
use std::marker::PhantomData;
use std::ptr;

/// `std::shared_ptr<T>`: the object, then its control block.
#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct SharedPtr {
    pub obj: *mut c_void,
    pub ctrl: *mut c_void,
}

impl SharedPtr {
    pub const NULL: SharedPtr = SharedPtr {
        obj: ptr::null_mut(),
        ctrl: ptr::null_mut(),
    };

    pub fn is_null(&self) -> bool {
        self.obj.is_null()
    }
}

/// `std::vector<T>`: begin, end, end of capacity.
#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct StdVector {
    pub begin: *mut c_void,
    pub end: *mut c_void,
    pub cap: *mut c_void,
}

impl StdVector {
    #[cfg(test)]
    pub const EMPTY: StdVector = StdVector {
        begin: ptr::null_mut(),
        end: ptr::null_mut(),
        cap: ptr::null_mut(),
    };

    /// The elements, `size` bytes each.
    ///
    /// # Safety
    /// The vector came from Apple's code and holds elements of `size` bytes.
    pub unsafe fn items<T>(&self) -> &[T] {
        let (begin, end) = (self.begin as usize, self.end as usize);
        if begin == 0 || end <= begin {
            return &[];
        }
        let n = (end - begin) / size_of::<T>();
        // SAFETY: per the caller, [begin, end) holds `n` initialized elements of T.
        unsafe { std::slice::from_raw_parts(self.begin.cast::<T>(), n) }
    }
}

/// The longest string libc++ keeps inline (the short form).
const SHORT_MAX: usize = 22;

/// Long-form word 0: `(len + 1) | 1`. This is not libc++'s own (even allocation size | 1),
/// which can claim one byte more than the buffer: with that, Apple's key requests for some
/// URIs fail ("Invalid CKC"). The old C bridge passed `1` for every string and worked; this
/// form is the one the live playback tests pass with.
const fn long_word0(len: usize) -> usize {
    (len + 1) | 1
}

/// `std::string`, 24 bytes. Short form: byte 0 is `len << 1` (bit 0 clear), the bytes and
/// a NUL follow inline. Long form: word 0 is [`long_word0`], word 1 the length, word 2 the
/// heap buffer.
///
/// Apple's functions take strings by const reference and copy what they keep, so a long
/// string may point at memory the caller owns for the call; `'a` ties it to that memory.
#[repr(C, align(8))]
pub struct StdString<'a> {
    rep: [u8; 24],
    _borrows: PhantomData<&'a [u8]>,
}

impl<'a> StdString<'a> {
    /// An empty string, also the slot a function returning a string by value fills in.
    pub fn new() -> StdString<'static> {
        StdString {
            rep: [0; 24],
            _borrows: PhantomData,
        }
    }

    /// `s` for a call that takes it by const reference: inline when it fits, else pointing
    /// at `s`.
    pub fn borrowed(s: &'a CStr) -> StdString<'a> {
        let bytes = s.to_bytes();
        if bytes.len() <= SHORT_MAX {
            Self::short(bytes)
        } else {
            Self::long(bytes.len(), bytes.as_ptr() as usize)
        }
    }

    /// `s` for a parameter taken by value, which the callee may move from and later free:
    /// a long string gets a `malloc` buffer, as libc++ would, and is never freed here.
    pub fn owned(s: &str) -> StdString<'static> {
        let bytes = s.as_bytes();
        if bytes.len() <= SHORT_MAX {
            return StdString::short(bytes);
        }
        // SAFETY: a fresh allocation of len + 1 bytes, filled before use; ownership passes to
        // the callee.
        let buf = unsafe { libc::malloc(bytes.len() + 1) }.cast::<u8>();
        assert!(!buf.is_null(), "out of memory");
        // SAFETY: `buf` holds len + 1 bytes.
        unsafe {
            ptr::copy_nonoverlapping(bytes.as_ptr(), buf, bytes.len());
            *buf.add(bytes.len()) = 0;
        }
        StdString::long(bytes.len(), buf as usize)
    }

    fn long<'b>(len: usize, ptr: usize) -> StdString<'b> {
        let mut rep = [0u8; 24];
        for (i, w) in [long_word0(len), len, ptr].into_iter().enumerate() {
            rep[i * 8..i * 8 + 8].copy_from_slice(&w.to_ne_bytes());
        }
        StdString {
            rep,
            _borrows: PhantomData,
        }
    }

    fn short<'b>(bytes: &[u8]) -> StdString<'b> {
        let mut rep = [0u8; 24];
        rep[0] = (bytes.len() as u8) << 1;
        rep[1..1 + bytes.len()].copy_from_slice(bytes);
        StdString {
            rep,
            _borrows: PhantomData,
        }
    }

    fn word(&self, i: usize) -> usize {
        usize::from_ne_bytes(self.rep[i * 8..i * 8 + 8].try_into().expect("8 bytes"))
    }

    /// The string's bytes.
    pub fn bytes(&self) -> &[u8] {
        if self.rep[0] & 1 == 0 {
            let len = usize::from(self.rep[0] >> 1).min(SHORT_MAX);
            return &self.rep[1..1 + len];
        }
        let (len, data) = (self.word(1), self.word(2));
        if data == 0 || len == 0 {
            return &[];
        }
        // SAFETY: a long string's buffer holds `len` bytes while the string lives.
        unsafe { std::slice::from_raw_parts(data as *const u8, len) }
    }

    pub fn to_string_lossy(&self) -> String {
        String::from_utf8_lossy(self.bytes()).into_owned()
    }

    pub fn as_raw(&self) -> *const StdString<'static> {
        (self as *const Self).cast()
    }

    pub fn as_mut_ptr(&mut self) -> *mut StdString<'a> {
        self
    }
}

/// Reads a string Apple's code returned by reference. "" for NULL.
///
/// # Safety
/// `s` is NULL or points at a live `std::string`.
pub unsafe fn read_string(s: *const StdString<'_>) -> String {
    if s.is_null() {
        return String::new();
    }
    // SAFETY: per the caller.
    unsafe { &*s }.to_string_lossy()
}

/// The vtable of a libc++ `std::function` callable (`__base<R(Args...)>`), as Apple's code
/// calls it: through the object's first word.
#[repr(C)]
pub struct CallableVTable {
    pub destructor: unsafe extern "C" fn(*mut Callable),
    pub deleting_destructor: unsafe extern "C" fn(*mut Callable),
    pub clone: unsafe extern "C" fn(*const Callable) -> *mut Callable,
    pub clone_into: unsafe extern "C" fn(*const Callable, *mut Callable),
    pub destroy: unsafe extern "C" fn(*mut Callable),
    pub destroy_deallocate: unsafe extern "C" fn(*mut Callable),
    /// `operator()`: `this`, then each argument by reference.
    pub invoke: *const c_void,
    pub target: unsafe extern "C" fn(*const Callable, *const c_void) -> *const c_void,
    pub target_type: unsafe extern "C" fn(*const Callable) -> *const c_void,
}

// SAFETY: a table of function pointers, never written after construction.
unsafe impl Sync for CallableVTable {}

/// A callable that is a vtable and nothing else: what it does is fixed by `invoke`.
#[repr(C)]
#[derive(Clone, Copy)]
pub struct Callable {
    pub vtable: &'static CallableVTable,
}

/// `std::function<F>`, 40 bytes: a 32-byte inline buffer, then the callable. Apple's
/// copy constructor clones a callable that lives outside the buffer through `clone`.
#[repr(C)]
pub struct StdFunction {
    buf: [usize; 4],
    callable: *mut Callable,
}

impl StdFunction {
    /// A function whose callable lives on the heap, for good: Apple keeps copies.
    pub fn leaked(vtable: &'static CallableVTable) -> &'static StdFunction {
        let callable = Box::into_raw(Box::new(Callable { vtable }));
        Box::leak(Box::new(StdFunction {
            buf: [0; 4],
            callable,
        }))
    }
}

unsafe extern "C" fn callable_noop(_: *mut Callable) {}

unsafe extern "C" fn callable_free(this: *mut Callable) {
    // SAFETY: every Callable not inside a buffer came from Box::new in `leaked` or `clone`.
    drop(unsafe { Box::from_raw(this) });
}

unsafe extern "C" fn callable_clone(this: *const Callable) -> *mut Callable {
    // SAFETY: `this` is a live Callable.
    Box::into_raw(Box::new(unsafe { *this }))
}

unsafe extern "C" fn callable_clone_into(this: *const Callable, dest: *mut Callable) {
    // SAFETY: `dest` is a function's 32-byte buffer, big and aligned enough for a Callable.
    unsafe { dest.write(*this) }
}

unsafe extern "C" fn callable_no_target(_: *const Callable, _: *const c_void) -> *const c_void {
    ptr::null()
}

unsafe extern "C" fn callable_no_type(_: *const Callable) -> *const c_void {
    ptr::null()
}

impl CallableVTable {
    /// The vtable of a callable that runs `invoke`.
    pub const fn new(invoke: *const c_void) -> CallableVTable {
        CallableVTable {
            destructor: callable_noop,
            deleting_destructor: callable_free,
            clone: callable_clone,
            clone_into: callable_clone_into,
            destroy: callable_noop,
            destroy_deallocate: callable_free,
            invoke,
            target: callable_no_target,
            target_type: callable_no_type,
        }
    }
}

/// Memory for one libc++ `make_shared<T>()` built by hand: the control block (vtable, strong
/// and weak counts, both zero) with the object `offset` bytes in, `size` bytes in all.
/// `vtable` is the `__shared_ptr_emplace<T>` vtable symbol. Allocated with `calloc` and never
/// freed here: Apple's code holds references and releases them with its allocator.
///
/// # Safety
/// `vtable` points at the vtable symbol of `__shared_ptr_emplace<T>` and `offset` is where
/// libc++ places T in it.
pub unsafe fn emplace(vtable: *const c_void, size: usize, offset: usize) -> SharedPtr {
    // SAFETY: a zeroed allocation of `size` bytes.
    let block = unsafe { libc::calloc(1, size) }.cast::<u8>();
    assert!(!block.is_null(), "out of memory");
    // SAFETY: the symbol is the vtable's start (offset to top, type info); objects point two
    // words in. The block is at least one word long.
    unsafe {
        block
            .cast::<*const c_void>()
            .write(vtable.cast::<u8>().add(16).cast())
    };
    SharedPtr {
        // SAFETY: offset < size per the caller.
        obj: unsafe { block.add(offset) }.cast(),
        ctrl: block.cast(),
    }
}

/// `StoreErrorCondition::errorCode()` returns a reference to this, not the code itself.
#[repr(C)]
pub struct ErrorCode {
    pub value: c_int,
    _pad: c_int,
    _category: *const c_void,
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::mem::{align_of, offset_of, size_of};

    #[test]
    fn layouts_match_libcxx() {
        assert_eq!(size_of::<SharedPtr>(), 16);
        assert_eq!(size_of::<StdVector>(), 24);
        assert_eq!(size_of::<StdString>(), 24);
        assert_eq!(align_of::<StdString>(), 8);
        assert_eq!(size_of::<StdFunction>(), 40);
        assert_eq!(offset_of!(StdFunction, callable), 0x20);
        assert_eq!(size_of::<CallableVTable>(), 9 * 8);
        assert_eq!(offset_of!(CallableVTable, clone), 0x10);
        assert_eq!(offset_of!(CallableVTable, clone_into), 0x18);
        assert_eq!(offset_of!(CallableVTable, invoke), 0x30);
    }

    #[test]
    fn short_strings_are_inline() {
        let s = StdString::borrowed(c"HLS");
        assert_eq!(s.rep[0], 3 << 1);
        assert_eq!(&s.rep[1..5], b"HLS\0");
        assert_eq!(s.bytes(), b"HLS");
        let s = StdString::borrowed(c"0123456789abcdefghijkl");
        assert_eq!(s.rep[0] & 1, 0, "22 bytes still fit inline");
        assert_eq!(s.bytes(), b"0123456789abcdefghijkl");
    }

    #[test]
    fn long_strings_point_at_their_bytes() {
        let text = c"https://play.itunes.apple.com/WebObjects/MZPlay.woa/music/fps";
        let s = StdString::borrowed(text);
        assert_eq!(s.word(0) & 1, 1);
        assert_eq!(s.word(1), text.to_bytes().len());
        assert_eq!(s.word(2), text.as_ptr() as usize);
        assert_eq!(s.bytes(), text.to_bytes());

        let owned = StdString::owned("a string longer than twenty-two bytes");
        assert_eq!(owned.bytes(), b"a string longer than twenty-two bytes");
        assert_ne!(owned.word(2), 0);
    }

    #[test]
    fn empty_and_null_strings_read_as_empty() {
        assert_eq!(StdString::new().bytes(), b"");
        // SAFETY: NULL is allowed.
        assert_eq!(unsafe { read_string(ptr::null()) }, "");
    }

    #[test]
    fn a_cloned_callable_keeps_its_vtable() {
        unsafe extern "C" fn invoke(_: *mut Callable) {}
        static VT: CallableVTable = CallableVTable::new(invoke as *const c_void);
        let f = StdFunction::leaked(&VT);
        // SAFETY: the callable is live; clone and destroy_deallocate pair up.
        unsafe {
            let copy = (VT.clone)(f.callable);
            assert!(std::ptr::eq((*copy).vtable, &VT));
            let mut buf = [0usize; 4];
            (VT.clone_into)(f.callable, buf.as_mut_ptr().cast());
            assert_eq!(buf[0], &VT as *const _ as usize);
            (VT.destroy_deallocate)(copy);
        }
    }

    #[test]
    fn vectors_list_their_elements() {
        let items = [SharedPtr::NULL; 3];
        let v = StdVector {
            begin: items.as_ptr().cast_mut().cast(),
            // SAFETY: one past the end of `items`.
            end: unsafe { items.as_ptr().add(3) }.cast_mut().cast(),
            cap: ptr::null_mut(),
        };
        // SAFETY: v spans `items`.
        assert_eq!(unsafe { v.items::<SharedPtr>() }.len(), 3);
        // SAFETY: an empty vector.
        assert!(unsafe { StdVector::EMPTY.items::<SharedPtr>() }.is_empty());
    }
}

#[cfg(test)]
mod long_form_tests {
    use super::*;
    use std::ffi::CString;

    /// Pins the long form the live tests pass with, so it is not "fixed" back by accident.
    #[test]
    fn long_strings_keep_the_proven_encoding() {
        for len in [23usize, 24, 25, 100, 101] {
            let text = "x".repeat(len);
            let c = CString::new(text.clone()).unwrap();
            for s in [StdString::borrowed(&c), StdString::owned(&text)] {
                assert_eq!(s.word(0), (len + 1) | 1, "word 0 for {len}");
                assert_eq!(s.bytes(), text.as_bytes());
            }
        }
    }
}
