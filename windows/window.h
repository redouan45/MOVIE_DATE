// Movie Date's own window. The page is drawn by WebView2, the web engine that comes with Windows.
// WebView2 is used through its plain COM interface. The numbers are places in Microsoft's published interface tables.
#include <objbase.h>
#include <dwmapi.h>
typedef struct {
    const GUID *iid;
    HRESULT (*fn)(void *a, void *b);
} Act;
typedef struct {
    void **table;
    const Act *act;
} Handler;
#define AT(o, n) ((*(void ***)(o))[n])
#define CALL(o, n, types, ...) ((HRESULT(STDMETHODCALLTYPE *) types)AT(o, n))(o, ##__VA_ARGS__)
#define DROP(o)                                                \
    do {                                                       \
        if (o) {                                               \
            ((ULONG(STDMETHODCALLTYPE *)(void *))AT(o, 2))(o); \
            o = NULL;                                          \
        }                                                      \
    } while (0)
#define HOLD(o) ((ULONG(STDMETHODCALLTYPE *)(void *))AT(o, 1))(o)
enum {
    ENV_CONTROLLER = 3,
    CTL_BOUNDS = 6,
    CTL_FOCUS = 12,
    CTL_MOVED = 23,
    CTL_CLOSE = 24,
    CTL_WEB = 25,
    WEB_SETTINGS = 3,
    WEB_GO = 5,
    WEB_ON_GO = 7,
    WEB_ON_FAIL = 25,
    WEB_RUN = 29,
    WEB_RELOAD = 31,
    WEB_ON_NEW = 44,
    WEB_ON_FULL = 52,
    WEB_FULL = 54,
    SET_STATUS = 10,
    SET_TOOLS = 12
};

static HRESULT STDMETHODCALLTYPE hQuery(void *me, const GUID *g, void **out) {
    if (IsEqualGUID(g, &IID_IUnknown) || IsEqualGUID(g, ((Handler *)me)->act->iid)) {
        *out = me;
        return S_OK;
    }
    *out = NULL;
    return E_NOINTERFACE;
}
static ULONG STDMETHODCALLTYPE hRef(void *me) { return 1; }  // these live as long as the program
static HRESULT STDMETHODCALLTYPE hInvoke(void *me, void *a, void *b) { return ((Handler *)me)->act->fn(a, b); }
static void *hTable[] = {hQuery, hRef, hRef, hInvoke};
#define HANDLER(name, a, b, c, ...)                      \
    static HRESULT name##Fn(void *, void *);             \
    static const GUID name##Id = {a, b, c, __VA_ARGS__}; \
    static const Act name##Act = {&name##Id, name##Fn};  \
    static Handler name = {hTable, &name##Act}
HANDLER(onEnv, 0x4e8a3389, 0xc9d8, 0x4bd2, {0xb6, 0xb5, 0x12, 0x4f, 0xee, 0x6c, 0xc1, 0x4d});
HANDLER(onCtl, 0x6c4819f3, 0xc9b7, 0x4260, {0x81, 0x27, 0xc9, 0xf5, 0xbd, 0xe7, 0xf6, 0x8c});
HANDLER(onBye, 0x49511172, 0xcc67, 0x4bca, {0x99, 0x23, 0x13, 0x71, 0x12, 0xf4, 0xc4, 0xcc});
HANDLER(onNew, 0xd4c185fe, 0xc81c, 0x4989, {0x97, 0xaf, 0x2d, 0x3f, 0xa7, 0xab, 0x56, 0x51});
HANDLER(onGo, 0x9adbe429, 0xf36d, 0x432b, {0x9d, 0xdc, 0xf8, 0x88, 0x1f, 0xbd, 0x76, 0xe3});
HANDLER(onFull, 0xe45d98b1, 0xafef, 0x45be, {0x8b, 0xaf, 0x6c, 0x77, 0x28, 0x86, 0x7f, 0x73});
HANDLER(onFail, 0x79e0aea4, 0x990b, 0x42d9, {0xaa, 0x1d, 0x0f, 0xcc, 0x2e, 0x5b, 0xc7, 0xf1});

// Settings for the web engine: let a movie your partner starts also start here, plus anything given for testing.
static wchar_t extra[1000] = L"--autoplay-policy=no-user-gesture-required";
static HRESULT give(const wchar_t *x, wchar_t **out) {
    SIZE_T n = (lstrlenW(x) + 1) * sizeof *x;
    if (!(*out = CoTaskMemAlloc(n))) return E_OUTOFMEMORY;
    memcpy(*out, x, n);
    return S_OK;
}
static const GUID optId = {0x2fde08a8, 0x1e9a, 0x4766, {0x8c, 0x05, 0x95, 0xa9, 0xce, 0xb9, 0xd1, 0xc5}};
static HRESULT STDMETHODCALLTYPE oQuery(void *me, const GUID *g, void **out) {
    if (IsEqualGUID(g, &IID_IUnknown) || IsEqualGUID(g, &optId)) {
        *out = me;
        return S_OK;
    }
    *out = NULL;
    return E_NOINTERFACE;
}
static HRESULT STDMETHODCALLTYPE oArgs(void *me, wchar_t **out) { return give(extra, out); }
static HRESULT STDMETHODCALLTYPE oNone(void *me, wchar_t **out) {
    *out = NULL;
    return S_OK;
}
static HRESULT STDMETHODCALLTYPE oVersion(void *me, wchar_t **out) {
    return give(L"100.0.1185.39", out);
}  // any engine from 2022 on
static HRESULT STDMETHODCALLTYPE oNo(void *me, BOOL *out) {
    *out = FALSE;
    return S_OK;
}
static HRESULT STDMETHODCALLTYPE oSet(void *me, void *x) { return S_OK; }
static void *oTable[] = {oQuery, hRef, hRef, oArgs, oSet, oNone, oSet, oVersion, oSet, oNo, oSet},
            *options[] = {oTable};

static HWND frame;
static void *env, *ctl, *web;
static BOOL full, closing, noWindow, frameLink, isLoaded;
static int after;  // after: what to open once the window has closed (1 window, 2 browser)
static WINDOWPLACEMENT before;
static ULONGLONG lastCrash;
static void openWindow(BOOL withLink);
static void openBrowser(BOOL withLink);
static void note(const char *what, HRESULT hr) {  // one line in log.txt, so a problem can be found later
    char x[200];
    int n = wsprintfA(x, "Window: %s (%08lx)\r\n", what, (unsigned long)hr);
    DWORD d;
    HANDLE f = CreateFileW(logf, FILE_APPEND_DATA, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_ALWAYS, 0, NULL);
    if (f != INVALID_HANDLE_VALUE) {
        WriteFile(f, x, n, &d, NULL);
        CloseHandle(f);
    }
}

static void fit(void) {
    if (!ctl || !frame) return;
    RECT r;
    GetClientRect(frame, &r);
    CALL(ctl, CTL_BOUNDS, (void *, RECT), r);
}
static void run(const wchar_t *js, void *then) {
    if (web) CALL(web, WEB_RUN, (void *, const wchar_t *, void *), js, then);
}
static void toFront(void) {
    if (IsIconic(frame)) ShowWindow(frame, SW_RESTORE);
    SetForegroundWindow(frame);
}
static void shutFrame(void) {  // the page has said goodbye, or didn't answer
    if (!frame) return;
    HWND f = frame;
    frame = NULL;
    if (ctl) CALL(ctl, CTL_CLOSE, (void *));
    DROP(web);
    DROP(ctl);
    DROP(env);
    full = closing = isLoaded = FALSE;
    DestroyWindow(f);
    int n = after;
    after = 0;
    if (quitting) return;
    if (n == 1)
        openWindow(FALSE);
    else if (n == 2)
        openBrowser(FALSE);
}
static void giveUp(void) {
    noWindow = TRUE;
    BOOL l = frameLink;
    after = 0;
    shutFrame();
    openBrowser(l);
}  // no web engine here: use the browser

static void setFull(BOOL on) {
    if (on == full || !frame) return;
    full = on;
    LONG_PTR s = GetWindowLongPtrW(frame, GWL_STYLE);
    if (on) {
        MONITORINFO m = {sizeof m};
        before.length = sizeof before;
        GetWindowPlacement(frame, &before);
        GetMonitorInfoW(MonitorFromWindow(frame, MONITOR_DEFAULTTONEAREST), &m);
        SetWindowLongPtrW(frame, GWL_STYLE, s & ~WS_OVERLAPPEDWINDOW);
        SetWindowPos(frame, HWND_TOP, m.rcMonitor.left, m.rcMonitor.top, m.rcMonitor.right - m.rcMonitor.left,
                     m.rcMonitor.bottom - m.rcMonitor.top, SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
    } else {
        SetWindowLongPtrW(frame, GWL_STYLE, s | WS_OVERLAPPEDWINDOW);
        SetWindowPlacement(frame, &before);
        SetWindowPos(frame, NULL, 0, 0, 0, 0,
                     SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
    }
}
static void remember(void) {  // size and place, for next time
    WINDOWPLACEMENT p = {sizeof p};
    if (full)
        p = before;
    else if (!GetWindowPlacement(frame, &p))
        return;
    HKEY k;
    if (!RegCreateKeyExW(HKEY_CURRENT_USER, OWNKEY, 0, NULL, 0, KEY_SET_VALUE, NULL, &k, NULL)) {
        RegSetValueExW(k, L"Window", 0, REG_BINARY, (BYTE *)&p, sizeof p);
        RegCloseKey(k);
    }
}
static HRESULT onEnvFn(void *hr, void *e) {
    if (!frame) return S_OK;
    if (FAILED((HRESULT)(LONG_PTR)hr) || !e) note("web engine didn't start", (HRESULT)(LONG_PTR)hr);
    if (FAILED((HRESULT)(LONG_PTR)hr) || !e) {
        giveUp();
        return S_OK;
    }
    env = e;
    HOLD(env);
    if (FAILED(CALL(env, ENV_CONTROLLER, (void *, HWND, void *), frame, &onCtl))) giveUp();
    return S_OK;
}
static HRESULT onCtlFn(void *hr, void *c) {
    if (!frame) return S_OK;
    if (FAILED((HRESULT)(LONG_PTR)hr) || !c) note("page area wasn't made", (HRESULT)(LONG_PTR)hr);
    if (FAILED((HRESULT)(LONG_PTR)hr) || !c) {
        giveUp();
        return S_OK;
    }
    ctl = c;
    HOLD(ctl);
    if (FAILED(CALL(ctl, CTL_WEB, (void *, void **), &web)) || !web) {
        giveUp();
        return S_OK;
    }
    void *s = NULL;
    if (SUCCEEDED(CALL(web, WEB_SETTINGS, (void *, void **), &s)) && s) {
        CALL(s, SET_STATUS, (void *, BOOL), FALSE);
        CALL(s, SET_TOOLS, (void *, BOOL), FALSE);
        DROP(s);
    }
    INT64 t;
    CALL(web, WEB_ON_GO, (void *, void *, INT64 *), &onGo, &t);
    CALL(web, WEB_ON_NEW, (void *, void *, INT64 *), &onNew, &t);
    CALL(web, WEB_ON_FULL, (void *, void *, INT64 *), &onFull, &t);
    CALL(web, WEB_ON_FAIL, (void *, void *, INT64 *), &onFail, &t);
    note("open", 0);
    fit();
    CALL(web, WEB_GO, (void *, const wchar_t *), frameLink ? URL L"#link" : URL);
    frameLink = FALSE;
    isLoaded = TRUE;
    if (GetForegroundWindow() == frame) CALL(ctl, CTL_FOCUS, (void *, int), 0);
    return S_OK;
}
static void outside(const wchar_t *u) {
    if (!wcsncmp(u, L"https://", 8) || !wcsncmp(u, L"http://", 7))
        ShellExecuteW(NULL, L"open", u, NULL, NULL, SW_SHOWNORMAL);
}
static HRESULT onGoFn(void *w, void *a) {  // only Movie Date's own page may be shown in here
    wchar_t *u = NULL;
    CALL(a, 3, (void *, wchar_t **), &u);
    if (u && wcsncmp(u, URL, lstrlenW(URL))) {
        CALL(a, 8, (void *, BOOL), TRUE);
        outside(u);
    }
    CoTaskMemFree(u);
    return S_OK;
}
static HRESULT onNewFn(void *w, void *a) {
    wchar_t *u = NULL;
    CALL(a, 3, (void *, wchar_t **), &u);
    CALL(a, 6, (void *, BOOL), TRUE);
    if (u) outside(u);
    CoTaskMemFree(u);
    return S_OK;
}
static HRESULT onFullFn(void *w, void *a) {
    BOOL f = FALSE;
    CALL(web, WEB_FULL, (void *, BOOL *), &f);
    setFull(f);
    return S_OK;
}
static HRESULT onFailFn(void *w, void *a) {  // the page crashed: load it again
    int kind = 0;
    CALL(a, 3, (void *, int *), &kind);
    note("page stopped", kind);
    ULONGLONG t = GetTickCount64();
    BOOL again = t - lastCrash > 10000;
    lastCrash = t;
    if (kind == 0) {
        after = again ? 1 : 0;
        PostMessageW(frame, WM_TIMER, 4, 0);
    } else if (kind == 1 && again)
        CALL(web, WEB_RELOAD, (void *));
    return S_OK;
}
static HRESULT onByeFn(void *hr, void *r) {  // the page's answer when the window is closed
    if (!frame) return S_OK;
    if (r && !wcscmp(r, L"\"busy\"")) {
        KillTimer(frame, 4);
        if (MessageBoxW(frame, L"A file is still being sent. Close anyway?", L"Movie Date",
                        MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2) != IDYES) {
            closing = FALSE;
            after = 0;
            return S_OK;
        }
        run(L"goodbye(true)", NULL);
    }
    ShowWindow(frame, SW_HIDE);
    SetTimer(frame, 4, 400, NULL);
    return S_OK;  // a moment for the goodbye to reach the other side
}
static LRESULT CALLBACK onFrame(HWND w, UINT m, WPARAM a, LPARAM b) {
    switch (m) {
        case WM_SIZE: fit(); return 0;
        case WM_MOVE:
            if (ctl) CALL(ctl, CTL_MOVED, (void *));
            return 0;
        case WM_SETFOCUS:
            if (ctl && isLoaded) CALL(ctl, CTL_FOCUS, (void *, int), 0);
            return 0;
        case WM_GETMINMAXINFO: {
            UINT d = GetDpiForWindow(w);
            ((MINMAXINFO *)b)->ptMinTrackSize = (POINT){MulDiv(400, d, 96), MulDiv(460, d, 96)};
            return 0;
        }
        case WM_DPICHANGED: {
            RECT *r = (RECT *)b;
            if (!full)
                SetWindowPos(w, NULL, r->left, r->top, r->right - r->left, r->bottom - r->top,
                             SWP_NOZORDER | SWP_NOACTIVATE);
            return 0;
        }
        case WM_CLOSE:
            if (closing) return 0;
            closing = TRUE;
            remember();
            if (!web) {
                PostMessageW(w, WM_TIMER, 4, 0);
                return 0;
            }
            SetTimer(w, 4, 2500, NULL);
            run(L"window.goodbye ? goodbye() : 'ok'", &onBye);
            return 0;
        case WM_TIMER:
            if (a == 4) {
                KillTimer(w, 4);
                if (w == frame) shutFrame();
            }
            return 0;
    }
    return DefWindowProcW(w, m, a, b);
}
static void openWindow(BOOL withLink) {
    if (frame) {
        if (closing) {
            after = 1;
            return;
        }
        if (withLink) {
            if (isLoaded)
                run(L"window.takeLink && takeLink()", NULL);
            else
                frameLink = TRUE;
        }
        toFront();
        return;
    }
    static HRESULT(STDAPICALLTYPE * create)(const wchar_t *, const wchar_t *, void *, void *);
    static HRESULT(STDAPICALLTYPE * version)(const wchar_t *, wchar_t **);
    if (!create && !noWindow) {
        wchar_t p[MAX_PATH * 3];
        wsprintfW(p, L"%s\\app\\WebView2Loader.dll", dir);
        HMODULE l = LoadLibraryW(p);
        wchar_t *v = NULL;
        if (l) {
            create = (void *)GetProcAddress(l, "CreateCoreWebView2EnvironmentWithOptions");
            version = (void *)GetProcAddress(l, "GetAvailableCoreWebView2BrowserVersionString");
        }
        HRESULT hr = l ? E_NOTIMPL : HRESULT_FROM_WIN32(GetLastError());
        if (create && version) hr = version(NULL, &v);
        if (FAILED(hr) || !v) {
            note("no web engine on this PC, using the browser", hr);
            noWindow = TRUE;
        }
        CoTaskMemFree(v);
        wchar_t x[800];
        DWORD n = GetEnvironmentVariableW(L"MOVIEDATE_WINDOW_ARGS", x, 800);
        if (n && n < 800) {
            lstrcatW(extra, L" ");
            lstrcatW(extra, x);
        }
    }
    if (noWindow) {
        openBrowser(withLink);
        return;
    }
    static ATOM made;
    HINSTANCE h = GetModuleHandleW(NULL);
    if (!made) {
        WNDCLASSEXW c = {sizeof c};
        c.lpfnWndProc = onFrame;
        c.hInstance = h;
        c.lpszClassName = L"MovieDateWindow";
        c.hCursor = LoadCursorW(NULL, (LPCWSTR)IDC_ARROW);
        c.hbrBackground = CreateSolidBrush(RGB(0x1c, 0x0a, 0x10));
        c.hIcon =
            LoadImageW(h, MAKEINTRESOURCEW(1), IMAGE_ICON, GetSystemMetrics(SM_CXICON), GetSystemMetrics(SM_CYICON), 0);
        c.hIconSm = LoadImageW(h, MAKEINTRESOURCEW(1), IMAGE_ICON, GetSystemMetrics(SM_CXSMICON),
                               GetSystemMetrics(SM_CYSMICON), 0);
        made = RegisterClassExW(&c);
    }
    RECT r;
    SystemParametersInfoW(SPI_GETWORKAREA, 0, &r, 0);
    UINT d = GetDpiForSystem();
    int aw = r.right - r.left, ah = r.bottom - r.top, W = min(MulDiv(1240, d, 96), aw * 9 / 10),
        H = min(MulDiv(800, d, 96), ah * 9 / 10);
    frameLink = withLink;
    frame = CreateWindowExW(0, L"MovieDateWindow", L"Movie Date", WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN,
                            r.left + (aw - W) / 2, r.top + (ah - H) / 2, W, H, NULL, NULL, h, NULL);
    if (!frame) {
        noWindow = TRUE;
        openBrowser(withLink);
        return;
    }
    BOOL dark = TRUE;
    DwmSetWindowAttribute(frame, 20, &dark, sizeof dark);
    COLORREF bar = RGB(0x2c, 0x10, 0x19);
    DwmSetWindowAttribute(frame, 35, &bar, sizeof bar);  // the title bar matches the app
    WINDOWPLACEMENT p = {0};
    DWORD n = sizeof p;
    if (!RegGetValueW(HKEY_CURRENT_USER, OWNKEY, L"Window", RRF_RT_REG_BINARY, NULL, &p, &n) && n == sizeof p &&
        p.length == sizeof p && MonitorFromRect(&p.rcNormalPosition, MONITOR_DEFAULTTONULL)) {
        if (p.showCmd != SW_SHOWMAXIMIZED) p.showCmd = SW_SHOWNORMAL;
        p.flags = 0;
        SetWindowPlacement(frame, &p);
    } else
        ShowWindow(frame, SW_SHOWNORMAL);
    SetForegroundWindow(frame);
    wchar_t u[MAX_PATH * 2];
    n = GetEnvironmentVariableW(L"LOCALAPPDATA", u, MAX_PATH);
    if (!n || n >= MAX_PATH) {
        giveUp();
        return;
    }
    lstrcatW(u, L"\\Movie Date");
    CreateDirectoryW(u, NULL);
    lstrcatW(u, L"\\Window");
    HRESULT hr = create(NULL, u, options, &onEnv);
    if (FAILED(hr)) {
        note("web engine refused", hr);
        giveUp();
    }
}
static void waitFor(DWORD ms) {
    ULONGLONG end = GetTickCount64() + ms;
    MSG m;
    while (GetTickCount64() < end) {
        while (PeekMessageW(&m, NULL, 0, 0, PM_REMOVE)) {
            if (m.message == WM_QUIT) return;
            TranslateMessage(&m);
            DispatchMessageW(&m);
        }
        MsgWaitForMultipleObjects(0, NULL, FALSE, 30, QS_ALLINPUT);
    }
}
