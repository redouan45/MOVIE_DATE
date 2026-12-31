// Two functions the prebuilt engine expects from the app: per-thread variables, and random bytes on Android 7 and 8.
#include <stddef.h>
#include <stdint.h>
extern int pthread_mutex_lock(void *), pthread_mutex_unlock(void *), pthread_key_create(int *, void (*)(void *)),
    pthread_setspecific(int, const void *);
extern void *pthread_getspecific(int), *memalign(size_t, size_t), *realloc(void *, size_t),
    *memcpy(void *, const void *, size_t), *memset(void *, int, size_t);
extern void abort(void);
extern long syscall(long, ...);
typedef struct {
    size_t size, align;
    uintptr_t index;
    void *value;
} control;  // layout fixed by the compiler
typedef struct {
    uintptr_t n;
    void *at[];
} table;
static long lock[8];
static uintptr_t count;
static int key, ready;
#define OUT __attribute__((visibility("default")))
OUT void *__emutls_get_address(control *c) {
    uintptr_t i = __atomic_load_n(&c->index, __ATOMIC_ACQUIRE);
    if (!i || !__atomic_load_n(&ready, __ATOMIC_ACQUIRE)) {
        pthread_mutex_lock(lock);
        if (!ready) {
            if (pthread_key_create(&key, 0)) abort();
            __atomic_store_n(&ready, 1, __ATOMIC_RELEASE);
        }
        if (!(i = c->index)) {
            i = ++count;
            __atomic_store_n(&c->index, i, __ATOMIC_RELEASE);
        }
        pthread_mutex_unlock(lock);
    }
    // Never freed: the engine has a handful of long-lived threads, and some read these while shutting down.
    table *t = pthread_getspecific(key);
    if (!t || t->n < i) {
        uintptr_t old = t ? t->n : 0, n = (i + 31) & ~(uintptr_t)15;
        t = realloc(t, sizeof(table) + n * sizeof(void *));
        if (!t) abort();
        memset(t->at + old, 0, (n - old) * sizeof(void *));
        t->n = n;
        pthread_setspecific(key, t);
    }
    void *p = t->at[i - 1];
    if (!p) {
        p = memalign(c->align < sizeof(void *) ? sizeof(void *) : c->align, c->size);
        if (!p) abort();
        if (c->value)
            memcpy(p, c->value, c->size);
        else
            memset(p, 0, c->size);
        t->at[i - 1] = p;
    }
    return p;
}
OUT int getentropy(void *buf, size_t n) {
#ifdef __aarch64__
    const long nr = 278;
#else
    const long nr = 384;
#endif
    for (size_t k = 0; k < n;) {
        long r = syscall(nr, (char *)buf + k, n - k, 0);
        if (r <= 0) return -1;
        k += r;
    }
    return 0;
}
