/*
 * Apple's libraries name libandroid.so, libOpenSLES.so and libdl.so as dependencies but
 * import nothing from them, so each is built from this empty source. The Android linker
 * provides the dl* functions itself.
 */
char ev_apple_android_stub;
