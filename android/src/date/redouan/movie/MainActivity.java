package date.redouan.movie;

import android.app.*;
import android.content.*;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Rect;
import android.graphics.drawable.ColorDrawable;
import android.net.*;
import android.net.wifi.WifiManager;
import android.os.*;
import android.provider.DocumentsContract;
import android.view.*;
import android.view.inputmethod.InputMethodManager;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.net.*;
import org.json.JSONObject;

/** Shows the Movie Date page, and runs the torrent engine for it inside the app. */
public class MainActivity extends Activity {
    static final String HOME = "http://127.0.0.1:8798/";
    static final int DARK = 0xff1b0a10, LIGHT = 0xffffe6df;
    static boolean started;
    // Android's answer about a new version. No other app can guess this name and pretend to be it.
    static final String INSTALLED = "date.redouan.movie." + java.util.UUID.randomUUID();
    boolean tv;
    Player player; // only on a TV
    WebView web;
    FrameLayout root;
    TextView wait;
    View full;
    WebChromeClient.CustomViewCallback fullDone;
    ValueCallback<Uri[]> picking;
    String magnet;
    boolean loaded;
    WifiManager.WifiLock wifi;
    final Handler ui = new Handler(Looper.getMainLooper());
    File log;
    Ended ended;
    long gone = -30000; // when the page last had to be opened again

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); // a TV may rest, see awake()
        UiModeManager mode = (UiModeManager) getSystemService(UI_MODE_SERVICE);
        tv = mode.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION
                || getPackageManager().hasSystemFeature("android.software.leanback");
        if (tv) registerReceiver(installed, new IntentFilter(INSTALLED));
        log = new File(getFilesDir(), "log.txt");
        ended = new Ended(this);
        root = new FrameLayout(this);
        root.setBackgroundColor(DARK);
        web = new WebView(this);
        if (tv)
            player = new Player(this, root, new Player.Page() {
                public void hear(JSONObject x) {
                    web.evaluateJavascript("window.tvMovieSays&&tvMovieSays(" + x + ")", null);
                }
            });
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        wait = new TextView(this);
        wait.setText("Starting Movie Date…");
        wait.setTextColor(LIGHT);
        wait.setTextSize(18);
        wait.setGravity(Gravity.CENTER);
        wait.setPadding(60, 60, 60, 60);
        wait.setBackgroundColor(DARK);
        root.addView(wait, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        // Full screen windows don't make room for the keyboard on their own, so lift the page above it.
        root.getViewTreeObserver().addOnGlobalLayoutListener(new ViewTreeObserver.OnGlobalLayoutListener() {
            public void onGlobalLayout() {
                Rect r = new Rect();
                root.getWindowVisibleDisplayFrame(r);
                int[] at = new int[2];
                root.getLocationOnScreen(at);
                int hidden = at[1] + root.getHeight() - r.bottom, pad = hidden > root.getHeight() / 6 ? hidden : 0;
                if (root.getPaddingBottom() != pad) {
                    root.setPadding(0, 0, 0, pad);
                    if (tv) js("window.tvKeyboard&&tvKeyboard(" + (pad > 0) + ")");
                }
                tellEdges();
            }
        });
        setupWeb();
        take(getIntent());
        WifiManager w = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
        if (w != null) {
            wifi = w.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "moviedate");
            wifi.setReferenceCounted(false);
        }
        // Finished movies go to a normal folder, which needs permission. Without it they stay inside the app.
        if (started)
            waitForEngine();
        else if (asked = checkSelfPermission(WRITE) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[] {WRITE}, 3);
        else
            begin();
    }

    void begin() {
        if (!started) {
            started = true;
            startEngine();
        }
        waitForEngine();
    }

    void setupWeb() {
        web.setBackgroundColor(tv ? Color.TRANSPARENT : DARK); // on a TV, the movie is behind the page
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setTextZoom(100);
        web.addJavascriptInterface(new Phone(), "MovieDatePhone"); // only our own page is ever loaded here
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, String url) {
                return !url.startsWith(HOME);
            } // never leave the player
            @Override
            public void onPageFinished(WebView v, String url) {
                if (url.startsWith(HOME)) {
                    loaded = true;
                    wait.setVisibility(View.GONE);
                    web.requestFocus();
                    fillMagnet();
                    checkPage();
                }
            }
            // Android takes the page away when memory is short. Without this, the whole app would close.
            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                if (v != web) return true;
                ended.write(d.didCrash() ? "The page stopped" : "Android closed the page: not enough memory");
                if (player != null) player.close();
                if (full != null) root.removeView(full);
                full = null;
                picking = null;
                loaded = false;
                int at = root.indexOfChild(web);
                root.removeView(web);
                web.destroy();
                web = new WebView(MainActivity.this);
                root.addView(web, at, new FrameLayout.LayoutParams(-1, -1));
                setupWeb();
                wait.setVisibility(View.VISIBLE);
                long now = SystemClock.elapsedRealtime();
                if (now - gone < 30000)
                    failed(ended.why); // it would only happen again
                else
                    web.loadUrl(HOME);
                gone = now;
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            /** Nothing, instead of Android's big grey play picture. */
            @Override
            public Bitmap getDefaultVideoPoster() {
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
            }
            @Override
            public void onShowCustomView(View v, CustomViewCallback cb) {
                if (full != null) {
                    cb.onCustomViewHidden();
                    return;
                }
                full = v;
                fullDone = cb;
                v.setBackgroundColor(Color.BLACK);
                root.addView(v, new FrameLayout.LayoutParams(-1, -1));
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                immersive(true);
            }
            @Override
            public void onHideCustomView() {
                if (full == null) return;
                root.removeView(full);
                full = null;
                fullDone.onCustomViewHidden();
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                immersive(false);
                tellEdges();
            }
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (picking != null) picking.onReceiveValue(null);
                picking = cb;
                boolean many = p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT)
                                   .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, many)
                                   .addCategory(Intent.CATEGORY_OPENABLE)
                                   .setType("*/*"); // Android has no common type for .srt
                try {
                    startActivityForResult(i, 1);
                } catch (ActivityNotFoundException e) {
                    picking = null;
                    cb.onReceiveValue(null);
                }
                return true;
            }
        });
    }

    @Override
    protected void onActivityResult(int code, int result, Intent d) {
        if (code == 4) {
            choosing = false;
            if (result == RESULT_OK && d != null && d.getData() != null)
                js("window.phoneFolder&&phoneFolder(" + JSONObject.quote(pathOf(d.getData())) + ")");
            return;
        }
        if (code != 1 || picking == null) return;
        Uri[] got = null;
        if (result == RESULT_OK && d != null) {
            ClipData c = d.getClipData();
            if (c != null && c.getItemCount() > 0) {
                got = new Uri[c.getItemCount()];
                for (int i = 0; i < got.length; i++) got[i] = c.getItemAt(i).getUri();
            } else if (d.getData() != null)
                got = new Uri[] {d.getData()};
        }
        picking.onReceiveValue(got);
        picking = null;
    }

    // ---- the folder for finished movies
    boolean choosing;
    /**
     * The normal path of a folder picked in Android's own picker, or nothing if it isn't in the phone's own storage.
     */
    static String pathOf(Uri tree) {
        String id = DocumentsContract.getTreeDocumentId(tree),
               own = Environment.getExternalStorageDirectory().getPath();
        if (id.startsWith("raw:")) return id.substring(4);
        if (!"com.android.externalstorage.documents".equals(tree.getAuthority())) return "";
        if (id.startsWith("primary:")) return own + "/" + id.substring(8);
        if (id.startsWith("home:")) return own + "/Documents/" + id.substring(5);
        return "";
    }
    static boolean metered(Context c) {
        ConnectivityManager m = (ConnectivityManager) c.getSystemService(CONNECTIVITY_SERVICE);
        return m != null && m.isActiveNetworkMetered();
    }

    // ---- received files
    static final String WRITE = "android.permission.WRITE_EXTERNAL_STORAGE";
    boolean asked;
    volatile boolean busy;
    File inbox() {
        File space = getExternalFilesDir(null);
        return new File(space == null ? getFilesDir() : space, "received");
    }
    void js(final String code) {
        ui.post(new Runnable() {
            public void run() { web.evaluateJavascript(code, null); }
        });
    }
    @Override
    public void onRequestPermissionsResult(int code, String[] p, int[] r) {
        if (code == 3)
            begin();
        else
            js("window.phoneReady&&phoneReady()");
    }

    final class Phone {
        /**
         * Returns true when there's nothing to wait for; otherwise phoneReady() is called once the person has
         * answered.
         */
        @JavascriptInterface
        public boolean ask() {
            if (asked || checkSelfPermission(WRITE) == PackageManager.PERMISSION_GRANTED) return true;
            asked = true;
            ui.post(new Runnable() {
                public void run() { requestPermissions(new String[] {WRITE}, 2); }
            });
            return false;
        }
        /** Copies a finished file from the app's own folder to Downloads > Movie Date. */
        @JavascriptInterface
        public void save(final String path, final String name) {
            new Thread(new Runnable() {
                public void run() {
                    boolean ok = false;
                    try {
                        File f = new File(path).getCanonicalFile();
                        if (f.getPath().startsWith(inbox().getCanonicalPath() + "/")) {
                            copyOut(f, name);
                            new File(path + ".saved").createNewFile();
                            ok = true;
                        }
                    } catch (Exception e) {
                        System.err.println("Saving: " + e);
                    }
                    js("window.phoneSaved&&phoneSaved(" + JSONObject.quote(path) + "," + ok + ")");
                }
            }).start();
        }
        /** Opens Android's folder picker. phoneFolder() gets the answer. */
        @JavascriptInterface
        public void pickFolder() {
            ui.post(new Runnable() {
                public void run() {
                    try {
                        choosing = true;
                        startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), 4);
                    } catch (ActivityNotFoundException e) {
                        choosing = false;
                        js("phoneFolder('')");
                    }
                }
            });
        }
        /** Is this a TV, with only a remote? */
        @JavascriptInterface
        public boolean tv() {
            return tv;
        }
        // ---- the movie, on a TV. See Player
        @JavascriptInterface
        public void movieOpen(final int n, final String url, final double at, final int audio, final double dur) {
            if (!url.startsWith(HOME)) return;
            ui.post(() -> player.open(n, url, (long) (at * 1000), audio, (long) (dur * 1000)));
        }
        @JavascriptInterface
        public void moviePlay(final boolean on) {
            ui.post(() -> player.play(on));
        }
        @JavascriptInterface
        public void movieSeek(final int n, final double at) {
            ui.post(() -> player.seek(n, (long) (at * 1000)));
        }
        @JavascriptInterface
        public void movieRate(final double r) {
            ui.post(() -> player.rate((float) r));
        }
        @JavascriptInterface
        public void movieFit(final String how) {
            ui.post(() -> player.fit(how));
        }
        @JavascriptInterface
        public void movieShow(final boolean on) {
            ui.post(() -> player.show(on));
        }
        @JavascriptInterface
        public void movieClose() {
            ui.post(() -> player.close());
        }
        /** Why the app closed unexpectedly, the last time it did. */
        @JavascriptInterface
        public String ended() {
            return ended.why;
        }
        @JavascriptInterface
        public String chips() {
            return Player.chips();
        }
        /** Opens the keyboard for the text field that's selected. */
        @JavascriptInterface
        public void keyboard() {
            ui.post(new Runnable() {
                public void run() {
                    web.requestFocus();
                    ((InputMethodManager) getSystemService(INPUT_METHOD_SERVICE)).showSoftInput(web, 0);
                }
            });
        }
        /** Keeps the screen on, or lets the TV start its screensaver. */
        @JavascriptInterface
        public void awake(final boolean on) {
            ui.post(new Runnable() {
                public void run() {
                    int keep = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
                    getWindow().setFlags(on ? keep : 0, keep);
                }
            });
        }
        /** Hands a new version, downloaded by the engine, to Android. Android asks before it installs anything. */
        @JavascriptInterface
        public void install(final String path) {
            new Thread(new Runnable() {
                public void run() {
                    try {
                        File f = new File(path).getCanonicalFile();
                        if (!f.getPath().startsWith(getFilesDir().getCanonicalPath() + "/")) return;
                        handOver(f);
                    } catch (Exception e) {
                        System.err.println("Installing: " + e);
                        js("window.notInstalled&&notInstalled('')");
                    }
                }
            }).start();
        }
        /** Tells the gallery and video apps about a new movie. */
        @JavascriptInterface
        public void found(String path) {
            android.media.MediaScannerConnection.scanFile(MainActivity.this, new String[] {path}, null, null);
        }
        @JavascriptInterface
        public boolean metered() {
            return MainActivity.metered(MainActivity.this);
        }
        /** True while something is downloading for later, so it can carry on when you switch apps. */
        @JavascriptInterface
        public void busy(boolean on) {
            busy = on;
        }
        /** Opens a new version's download in the phone's browser. */
        @JavascriptInterface
        public void openLink(final String url) {
            if (!url.startsWith("https://github.com/redouan45/MOVIE_DATE/")) return;
            ui.post(new Runnable() {
                public void run() {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url)));
                    } catch (ActivityNotFoundException e) {
                        Toast.makeText(MainActivity.this, "No browser was found.", Toast.LENGTH_LONG).show();
                    }
                }
            });
        }
        @JavascriptInterface
        public void downloads() {
            ui.post(new Runnable() {
                public void run() {
                    try {
                        startActivity(new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS));
                    } catch (ActivityNotFoundException e) {
                        Toast.makeText(MainActivity.this, "Open your Files app, then Downloads.", Toast.LENGTH_LONG)
                                .show();
                    }
                }
            });
        }
    }

    // ---- new versions on a TV, which often has no browser to download them with
    void handOver(File f) throws IOException {
        PackageInstaller p = getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams how =
                new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        how.setAppPackageName(getPackageName());
        PackageInstaller.Session s = p.openSession(p.createSession(how));
        try {
            pipe(new FileInputStream(f), s.openWrite("app", 0, f.length()));
            Intent done = new Intent(INSTALLED).setPackage(getPackageName());
            s.commit(PendingIntent.getBroadcast(this, 0, done, PendingIntent.FLAG_UPDATE_CURRENT).getIntentSender());
        } catch (IOException e) {
            s.abandon();
            throw e;
        } finally {
            s.close();
        }
    }
    final BroadcastReceiver installed = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            int how = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (how == PackageInstaller.STATUS_PENDING_USER_ACTION)
                startActivity((Intent) i.getParcelableExtra(Intent.EXTRA_INTENT));
            else if (how != PackageInstaller.STATUS_SUCCESS)
                js("window.notInstalled&&notInstalled('')");
        }
    };
    void copyOut(File f, String name) throws IOException {
        int dot = name.lastIndexOf('.');
        String type = dot < 0 ? null
                              : MimeTypeMap.getSingleton().getMimeTypeFromExtension(
                                        name.substring(dot + 1).toLowerCase(java.util.Locale.ROOT));
        if (type == null) type = "application/octet-stream";
        if (Build.VERSION.SDK_INT >= 29) { // MediaStore.Downloads: no permission needed
            ContentValues v = new ContentValues();
            v.put("_display_name", name);
            v.put("mime_type", type);
            v.put("relative_path", "Download/Movie Date");
            v.put("is_pending", 1);
            Uri u = getContentResolver().insert(Uri.parse("content://media/external/downloads"), v);
            if (u == null) throw new IOException("no entry");
            try {
                pipe(new FileInputStream(f), getContentResolver().openOutputStream(u));
            } catch (IOException e) {
                getContentResolver().delete(u, null, null);
                throw e;
            }
            v.clear();
            v.put("is_pending", 0);
            getContentResolver().update(u, v, null, null);
        } else {
            File d = new File(
                    Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Movie Date");
            d.mkdirs();
            File to = new File(d, name);
            if (to.exists()) to = new File(d, System.currentTimeMillis() + " " + name);
            pipe(new FileInputStream(f), new FileOutputStream(to));
        }
    }
    static void pipe(InputStream in, OutputStream out) throws IOException {
        try {
            byte[] b = new byte[262144];
            int k;
            while ((k = in.read(b)) > 0) out.write(b, 0, k);
        } finally {
            in.close();
            out.close();
        }
    }

    // ---- full screen
    // The LAYOUT flags let the movie use the space of the hidden bars. Without them Android keeps it empty.
    static final int WHOLE_SCREEN = View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
    void immersive(boolean on) {
        Window w = getWindow();
        w.getDecorView().setSystemUiVisibility(on ? WHOLE_SCREEN : 0);
        w.setBackgroundDrawable(new ColorDrawable(on ? Color.BLACK : DARK));
        root.setBackgroundColor(on ? Color.BLACK : DARK);
        if (Build.VERSION.SDK_INT < 28) return;
        try { // around the camera too. Newer than the toolkit this is built with, so reached by name
            WindowManager.LayoutParams p = w.getAttributes();
            int mode = !on ? 0 : Build.VERSION.SDK_INT >= 30 ? 3 : 1; // default, always, short edges
            p.getClass().getField("layoutInDisplayCutoutMode").setInt(p, mode);
            w.setAttributes(p);
        } catch (Exception e) {
            System.err.println("Camera edge: " + e);
        }
    }
    String edges = "";
    /**
     * Tells the page how much of the left and right side the camera takes in full screen, so no button ends up there.
     */
    void tellEdges() {
        int left = 0, right = 0;
        if (full != null && Build.VERSION.SDK_INT >= 28) {
            try {
                Object cut = WindowInsets.class.getMethod("getDisplayCutout").invoke(root.getRootWindowInsets());
                if (cut != null) {
                    left = (Integer) cut.getClass().getMethod("getSafeInsetLeft").invoke(cut);
                    right = (Integer) cut.getClass().getMethod("getSafeInsetRight").invoke(cut);
                }
            } catch (Exception e) {
                System.err.println("Camera edge: " + e);
            }
        }
        float d = getResources().getDisplayMetrics().density;
        String now = Math.round(left / d) + "," + Math.round(right / d);
        if (!loaded || now.equals(edges)) return;
        edges = now;
        js("window.phoneEdges&&phoneEdges(" + now + ")");
    }
    @Override
    public void onWindowFocusChanged(boolean f) {
        super.onWindowFocusChanged(f);
        if (f && full != null) immersive(true);
    }

    // ---- torrent engine
    static HttpURLConnection engine(String path, int patience) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(HOME + path).openConnection(java.net.Proxy.NO_PROXY);
        h.setConnectTimeout(patience);
        h.setReadTimeout(5000);
        return h;
    }
    void startEngine() {
        new Thread(null, new Runnable() {
            public void run() {
                try {
                    File dir = new File(getFilesDir(), "engine");
                    dir.mkdirs();
                    for (String n : new String[] {"helper.cjs", "index.html"})
                        pipe(getAssets().open(n), new FileOutputStream(new File(dir, n)));
                    File space = getExternalFilesDir(null);
                    if (space == null) space = getFilesDir();
                    String ff = getApplicationInfo().nativeLibraryDir + "/libffmpeg.so";
                    Engine.run(dir.getPath(), log.getPath(),
                            new String[] {"HOME", getFilesDir().getPath(), "TMPDIR", getCacheDir().getPath(), "NO_OPEN",
                                    "1", "PORT", "8798", "MOVIEDATE_DIR", new File(space, "movie").getPath(),
                                    "MOVIEDATE_DOWNLOADS",
                                    Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                                            .getPath(),
                                    "MOVIEDATE_FILES", inbox().getPath(), "MOVIEDATE_LIBRARY",
                                    new File(
                                            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES),
                                            "cashed_movies")
                                            .getPath(),
                                    "MOVIEDATE_STORAGE", Environment.getExternalStorageDirectory().getPath(),
                                    "MOVIEDATE_TV", tv ? "1" : "", "MOVIEDATE_METERED",
                                    metered(MainActivity.this) ? "1" : "", "MOVIEDATE_CONF",
                                    new File(getFilesDir(), "settings.json").getPath(), "MOVIEDATE_FFMPEG", ff},
                            new String[] {"node", "--max-old-space-size=384", new File(dir, "helper.cjs").getPath()});
                } catch (final Throwable e) {
                    ui.post(new Runnable() {
                        public void run() { failed(String.valueOf(e)); }
                    });
                }
            }
        }, "engine", 8 << 20).start();
    }
    void waitForEngine() {
        new Thread(new Runnable() {
            public void run() {
                for (int i = 0; i < 120; i++) {
                    try {
                        HttpURLConnection h = engine("hello", 500);
                        if (h.getResponseCode() == 200) {
                            ui.post(new Runnable() {
                                public void run() { web.loadUrl(HOME); }
                            });
                            return;
                        }
                    } catch (IOException e) {}
                    SystemClock.sleep(250);
                }
                ui.post(new Runnable() {
                    public void run() { failed("The movie engine didn’t start."); }
                });
            }
        }).start();
    }
    // An Android System WebView from before 2020 can't read the page, and would only show an empty screen.
    void checkPage() {
        web.evaluateJavascript("!!window.goBack", new ValueCallback<String>() {
            public void onReceiveValue(String r) {
                if ("true".equals(r)) return;
                wait.setText(
                        "Movie Date needs a newer “Android System WebView”.\n\nUpdate it in the Play Store on this "
                        + (tv ? "TV" : "phone") + ", then open Movie Date again.");
                wait.setVisibility(View.VISIBLE);
            }
        });
    }
    void failed(String why) {
        if (loaded) return;
        String t = "";
        try {
            RandomAccessFile r = new RandomAccessFile(log, "r");
            long n = r.length();
            r.seek(Math.max(0, n - 1200));
            byte[] b = new byte[(int) Math.min(n, 1200)];
            r.readFully(b);
            r.close();
            t = new String(b, "UTF-8");
        } catch (IOException e) {}
        wait.setTextSize(14);
        wait.setText("Movie Date couldn’t start on this " + (tv ? "TV" : "phone")
                + ".\nPlease send a screenshot of this page.\n\n" + why + "\nAndroid " + Build.VERSION.RELEASE + ", "
                + Build.MODEL + ", " + Build.SUPPORTED_ABIS[0] + "\n\n" + t);
    }

    // ---- magnet links opened from other apps
    void take(Intent i) {
        if (i != null && Intent.ACTION_VIEW.equals(i.getAction()) && i.getData() != null
                && "magnet".equals(i.getData().getScheme())) {
            magnet = i.getDataString();
            fillMagnet();
        }
    }
    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        take(i);
    }
    void fillMagnet() {
        if (!loaded || magnet == null) return;
        web.evaluateJavascript("window.openMagnet&&openMagnet(" + JSONObject.quote(magnet) + ")", null);
        magnet = null;
    }

    /** The play and skip buttons some remotes have. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        String k = null;
        switch (e.getKeyCode()) {
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                k = "MediaPlayPause";
                break;
            case KeyEvent.KEYCODE_MEDIA_PLAY:
                k = "MediaPlay";
                break;
            case KeyEvent.KEYCODE_MEDIA_PAUSE:
                k = "MediaPause";
                break;
            case KeyEvent.KEYCODE_MEDIA_REWIND:
                k = "MediaRewind";
                break;
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                k = "MediaFastForward";
                break;
            case KeyEvent.KEYCODE_MEDIA_NEXT:
                k = "MediaTrackNext";
                break;
        }
        if (!tv || !loaded || k == null) return super.dispatchKeyEvent(e);
        if (e.getAction() == KeyEvent.ACTION_DOWN)
            js("window.tvMediaKey&&tvMediaKey('" + k + "'," + (e.getRepeatCount() > 0) + ")");
        return true;
    }
    @Override
    public void onBackPressed() {
        if (full != null) {
            web.evaluateJavascript("document.exitFullscreen()", null);
            return;
        }
        web.evaluateJavascript("window.goBack?goBack():false", new ValueCallback<String>() {
            public void onReceiveValue(String r) {
                if (!"true".equals(r) && !isFinishing()) leave();
            }
        });
    }
    void leave() {
        new AlertDialog.Builder(this)
                .setMessage(busy ? "Close Movie Date? Your downloads will stop. To keep them going, just switch to "
                                        + "another app instead."
                                 : "Close Movie Date?")
                .setNegativeButton("Stay", null)
                .setPositiveButton("Close",
                        new DialogInterface.OnClickListener() {
                            public void onClick(DialogInterface d, int w) {
                                stopService(new Intent(MainActivity.this, Keeper.class));
                                if (!tv) {
                                    finish();
                                    return;
                                }
                                web.evaluateJavascript("window.tvClosed&&tvClosed()", null); // clears the movie
                                web.postDelayed(new Runnable() {
                                    public void run() { finish(); }
                                }, 700);
                            }
                        })
                .show();
    }
    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        stopService(new Intent(this, Keeper.class));
        if (wifi != null) wifi.acquire();
    }
    @Override
    protected void onPause() {
        super.onPause();
        boolean back = picking != null || choosing;
        if (busy && !back) Keeper.start(this);
        if (!back) web.onPause();
        if (tv) player.play(false); // the page hears about it once it's back
        if (wifi != null) wifi.release();
    }
    // Node can only start once per process, so leaving the app ends the process.
    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (isFinishing()) ended.normal();
        if (tv) {
            unregisterReceiver(installed);
            player.close();
        }
        web.destroy();
        if (isFinishing()) android.os.Process.killProcess(android.os.Process.myPid());
    }
}
