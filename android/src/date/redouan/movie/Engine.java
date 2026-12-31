package date.redouan.movie;

final class Engine {
    static {
        System.loadLibrary(
                "engine"); // also loads node, which takes two functions from it, so node must not be loaded first
    }
    static native int run(String dir, String log, String[] env, String[] args);
}
