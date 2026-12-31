// Starts Node inside the app. Linked straight against the phone's own libraries, so nothing from the build machine is
// pulled in.
#include <jni.h>
typedef unsigned long size;
extern int node_start(int, char **) __asm__("_ZN4node5StartEiPPc");
extern int open(const char *, int, ...);
extern int dup2(int, int);
extern int chdir(const char *);
extern int setenv(const char *, const char *, int);
extern size strlen(const char *);
extern void *memcpy(void *, const void *, size);
extern void *calloc(size, size);
JNIEXPORT jint JNICALL Java_date_redouan_movie_Engine_run(JNIEnv *e, jclass c, jstring dir, jstring log,
                                                          jobjectArray env, jobjectArray args) {
    const char *l = (*e)->GetStringUTFChars(e, log, 0), *d = (*e)->GetStringUTFChars(e, dir, 0);
    int fd = open(l, 01 | 0100 | 01000, 0600);
    if (fd >= 0) {
        dup2(fd, 1);
        dup2(fd, 2);
    }
    chdir(d);
    int n = (*e)->GetArrayLength(e, env);
    for (int i = 0; i + 1 < n; i += 2)
        setenv((*e)->GetStringUTFChars(e, (jstring)(*e)->GetObjectArrayElement(e, env, i), 0),
               (*e)->GetStringUTFChars(e, (jstring)(*e)->GetObjectArrayElement(e, env, i + 1), 0), 1);
    n = (*e)->GetArrayLength(e, args);
    // libuv expects all arguments in one continuous block of memory.
    size total = 0;
    for (int i = 0; i < n; i++)
        total += (*e)->GetStringUTFLength(e, (jstring)(*e)->GetObjectArrayElement(e, args, i)) + 1;
    char *buf = calloc(total, 1), **argv = calloc(n + 1, sizeof(char *)), *p = buf;
    for (int i = 0; i < n; i++) {
        const char *s = (*e)->GetStringUTFChars(e, (jstring)(*e)->GetObjectArrayElement(e, args, i), 0);
        size k = strlen(s) + 1;
        memcpy(p, s, k);
        argv[i] = p;
        p += k;
    }
    return node_start(n, argv);
}
