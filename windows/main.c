// Movie Date for Windows: runs the program hidden, and sits next to the clock.
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <shellapi.h>
#include <winhttp.h>
#include <wchar.h>

#define PORT 8798
#define URL L"http://localhost:8798/"
#define CLS L"MovieDateTray"
#define RUNKEY L"Software\\Microsoft\\Windows\\CurrentVersion\\Run"
#define OWNKEY L"Software\\Movie Date"
enum { WM_TRAY = WM_APP + 1, WM_OPEN, WM_READY, WM_GONE, ID_OPEN = 100, ID_START, ID_QUIT, ID_BROWSER };

static HWND win;
static HANDLE job, proc;
static UINT taskbar;
static NOTIFYICONDATAW ni;
static wchar_t dir[MAX_PATH * 2], self[MAX_PATH * 2], logf[MAX_PATH * 2];
static BOOL ready, wanted, quitting;
static char link[20000];
static int fails;
static ULONGLONG lastFail, lastOpen;  // link: a magnet link to open

// Asks the program on this PC something. Returns TRUE if it's Movie Date that answered.
static BOOL ask2(const wchar_t *verb, const wchar_t *path, const char *body) {
    BOOL ok = FALSE;
    char b[256] = {0};
    DWORD n = 0;
    HINTERNET s = WinHttpOpen(L"MovieDate", WINHTTP_ACCESS_TYPE_NO_PROXY, NULL, NULL, 0);
    if (!s) return FALSE;
    WinHttpSetTimeouts(s, 1500, 1500, 1500, 1500);
    HINTERNET c = WinHttpConnect(s, L"127.0.0.1", PORT, 0),
              r = c ? WinHttpOpenRequest(c, verb, path, NULL, NULL, NULL, 0) : NULL;
    if (r && WinHttpSendRequest(r, L"x-movie-date: 1", (DWORD)-1, (void *)body, lstrlenA(body), lstrlenA(body), 0) &&
        WinHttpReceiveResponse(r, NULL)) {
        WinHttpReadData(r, b, sizeof b - 1, &n);
        ok = strstr(b, "movie-date") != NULL;
    }
    if (r) WinHttpCloseHandle(r);
    if (c) WinHttpCloseHandle(c);
    WinHttpCloseHandle(s);
    return ok;
}
static BOOL ask(const wchar_t *verb, const wchar_t *path) { return ask2(verb, path, ""); }
static void openBrowser(BOOL withLink) {
    ULONGLONG t = GetTickCount64();
    if (t - lastOpen < 1500) return;
    lastOpen = t;
    ShellExecuteW(NULL, L"open", withLink ? URL L"#link" : URL, NULL, NULL, SW_SHOWNORMAL);
}
#include "window.h"
static BOOL linkWaits;  // a link was already handed to the program by a second copy of us
static void show(void) {
    BOOL m = linkWaits || (link[0] && ask2(L"POST", L"/link", link));
    link[0] = 0;
    linkWaits = FALSE;
    openWindow(m);
}
static void openPage(void) {
    if (ready)
        show();
    else
        wanted = TRUE;
}  // opens as soon as it's up

static void tray(DWORD what) {
    ni.cbSize = sizeof ni;
    ni.hWnd = win;
    ni.uID = 1;
    ni.uFlags = NIF_ICON | NIF_TIP | NIF_MESSAGE;
    ni.uCallbackMessage = WM_TRAY;
    if (!ni.hIcon)
        ni.hIcon = LoadImageW(GetModuleHandleW(NULL), MAKEINTRESOURCEW(1), IMAGE_ICON, GetSystemMetrics(SM_CXSMICON),
                              GetSystemMetrics(SM_CYSMICON), 0);
    lstrcpyW(ni.szTip, ready ? L"Movie Date" : L"Movie Date is starting");
    Shell_NotifyIconW(what, &ni);
}
static void tell(const wchar_t *title, const wchar_t *text) {
    NOTIFYICONDATAW n = ni;
    n.uFlags = NIF_INFO;
    n.dwInfoFlags = NIIF_USER;
    lstrcpynW(n.szInfoTitle, title, 64);
    lstrcpynW(n.szInfo, text, 256);
    Shell_NotifyIconW(NIM_MODIFY, &n);
}

// ---- start with Windows: one entry for this user only, no admin rights needed
static void startLine(wchar_t *out) { wsprintfW(out, L"\"%s\" --quiet", self); }
static BOOL startsUp(void) {
    return RegGetValueW(HKEY_CURRENT_USER, RUNKEY, L"Movie Date", RRF_RT_REG_SZ, NULL, NULL, NULL) == ERROR_SUCCESS;
}
static void setStart(BOOL on) {
    HKEY k;
    if (RegCreateKeyExW(HKEY_CURRENT_USER, RUNKEY, 0, NULL, 0, KEY_SET_VALUE, NULL, &k, NULL)) return;
    if (on) {
        wchar_t x[MAX_PATH * 2 + 20];
        startLine(x);
        RegSetValueExW(k, L"Movie Date", 0, REG_SZ, (BYTE *)x, (lstrlenW(x) + 1) * sizeof *x);
    } else
        RegDeleteValueW(k, L"Movie Date");
    RegCloseKey(k);
}
static BOOL firstTime(void) {
    HKEY k;
    DWORD one = 1, had;
    if (RegGetValueW(HKEY_CURRENT_USER, OWNKEY, L"Welcomed", RRF_RT_REG_DWORD, NULL, NULL, NULL) == ERROR_SUCCESS)
        return FALSE;
    if (!RegCreateKeyExW(HKEY_CURRENT_USER, OWNKEY, 0, NULL, 0, KEY_SET_VALUE, NULL, &k, &had)) {
        RegSetValueExW(k, L"Welcomed", 0, REG_DWORD, (BYTE *)&one, sizeof one);
        RegCloseKey(k);
    }
    return TRUE;
}

// ---- the program itself
static DWORD WINAPI watch(void *p) {  // tells the tray when it's up, and when it ends
    HANDLE h = p;
    for (;;) {
        if (WaitForSingleObject(h, 250) == WAIT_OBJECT_0) goto end;
        if (ask(L"GET", L"/hello")) {
            PostMessageW(win, WM_READY, 0, 0);
            break;
        }
    }
    WaitForSingleObject(h, INFINITE);
end:
    PostMessageW(win, WM_GONE, 0, (LPARAM)h);
    return 0;
}
static BOOL launch(void) {
    wchar_t cmd[MAX_PATH * 4], cwd[MAX_PATH * 2];
    wsprintfW(cwd, L"%s\\app", dir);
    wsprintfW(cmd, L"\"%s\\node.exe\" helper.cjs", cwd);
    SECURITY_ATTRIBUTES sa = {sizeof sa, NULL, TRUE};
    STARTUPINFOW si = {sizeof si};
    PROCESS_INFORMATION pi;
    HANDLE out = CreateFileW(logf, FILE_APPEND_DATA, FILE_SHARE_READ | FILE_SHARE_WRITE, &sa, OPEN_ALWAYS,
                             FILE_ATTRIBUTE_NORMAL, NULL),
           in = CreateFileW(L"NUL", GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, &sa, OPEN_EXISTING, 0, NULL);
    si.dwFlags = STARTF_USESTDHANDLES;
    si.hStdInput = in;
    si.hStdOutput = si.hStdError = out;
    BOOL ok = CreateProcessW(NULL, cmd, NULL, NULL, TRUE, CREATE_NO_WINDOW | CREATE_SUSPENDED, NULL, cwd, &si, &pi);
    if (out != INVALID_HANDLE_VALUE) CloseHandle(out);
    if (in != INVALID_HANDLE_VALUE) CloseHandle(in);
    if (!ok) return FALSE;
    AssignProcessToJobObject(job, pi.hProcess);
    ResumeThread(pi.hThread);
    CloseHandle(pi.hThread);
    proc = pi.hProcess;
    CloseHandle(CreateThread(NULL, 0, watch, proc, 0, NULL));
    return TRUE;
}
static void leave(void) {  // lets the program tidy up, then makes sure nothing is left running
    if (quitting) return;
    quitting = TRUE;
    Shell_NotifyIconW(NIM_DELETE, &ni);
    if (frame) {
        remember();
        run(L"window.goodbye && goodbye(true)", NULL);
        ShowWindow(frame, SW_HIDE);
        waitFor(500);
        shutFrame();
    }
    if (proc) {
        ask(L"POST", L"/quit");
        WaitForSingleObject(proc, 4000);
    }
    TerminateJobObject(job, 0);
    PostQuitMessage(0);
}
static void menu(void) {
    HMENU m = CreatePopupMenu();
    POINT p;
    GetCursorPos(&p);
    AppendMenuW(m, MF_STRING, ID_OPEN, L"Open Movie Date");
    AppendMenuW(m, MF_STRING, ID_BROWSER, L"Open in browser instead");
    AppendMenuW(m, MF_STRING | (startsUp() ? MF_CHECKED : 0), ID_START, L"Start with Windows");
    AppendMenuW(m, MF_SEPARATOR, 0, NULL);
    AppendMenuW(m, MF_STRING, ID_QUIT, L"Quit");
    SetMenuDefaultItem(m, ID_OPEN, FALSE);
    SetForegroundWindow(win);
    TrackPopupMenu(m, TPM_RIGHTBUTTON, p.x, p.y, 0, win, NULL);
    PostMessageW(win, WM_NULL, 0, 0);
    DestroyMenu(m);
}
static LRESULT CALLBACK onMessage(HWND w, UINT m, WPARAM a, LPARAM b) {
    if (m == taskbar && taskbar) {
        tray(NIM_ADD);
        return 0;
    }  // the taskbar restarted
    switch (m) {
        case WM_TRAY:
            if (LOWORD(b) == WM_LBUTTONUP)
                openPage();
            else if (LOWORD(b) == WM_RBUTTONUP)
                menu();
            return 0;
        case WM_COMMAND:
            if (LOWORD(a) == ID_OPEN)
                openPage();
            else if (LOWORD(a) == ID_START)
                setStart(!startsUp());
            else if (LOWORD(a) == ID_QUIT)
                leave();
            else if (LOWORD(a) == ID_BROWSER && ready) {
                if (frame) {
                    after = 2;
                    if (!closing) SendMessageW(frame, WM_CLOSE, 0, 0);
                } else
                    openBrowser(FALSE);
            }
            return 0;
        case WM_OPEN:
            if (a) linkWaits = TRUE;
            openPage();
            return 0;
        case WM_READY:
            ready = TRUE;
            tray(NIM_MODIFY);
            if (wanted) {
                wanted = FALSE;
                show();
            }
            if (firstTime())
                tell(L"Movie Date stays here",
                     L"It keeps running next to the clock. Right-click it to start it with Windows, or to quit.");
            return 0;
        case WM_GONE:
            CloseHandle((HANDLE)b);
            if (quitting) return 0;
            proc = NULL;
            ready = FALSE;
            tray(NIM_MODIFY);
            if (GetTickCount64() - lastFail > 300000) fails = 0;
            lastFail = GetTickCount64();
            if (++fails <= 3) {
                SetTimer(w, 1, 2000, NULL);
                return 0;
            }  // it stopped by itself: start it again
            if (MessageBoxW(NULL,
                            L"Movie Date keeps stopping. Try again?\n\nThe reason is in log.txt, in the .movie-date "
                            L"folder of your user folder.",
                            L"Movie Date", MB_RETRYCANCEL | MB_ICONWARNING | MB_SETFOREGROUND) == IDRETRY) {
                fails = 0;
                launch();
            } else
                leave();
            return 0;
        case WM_TIMER:
            KillTimer(w, 1);
            if (!proc && !quitting) launch();
            return 0;
        case WM_QUERYENDSESSION: return TRUE;
        case WM_ENDSESSION:
            if (a) leave();
            return 0;
        case WM_CLOSE: leave(); return 0;
    }
    return DefWindowProcW(w, m, a, b);
}
static int stop(const wchar_t *x) {
    MessageBoxW(NULL, x, L"Movie Date", MB_OK | MB_ICONINFORMATION | MB_SETFOREGROUND);
    return 1;
}

// Magnet links are plain text. Anything else in there is refused.
static void readLink(void) {
    int n;
    wchar_t **v = CommandLineToArgvW(GetCommandLineW(), &n);
    if (!v) return;
    for (int i = 1; i < n; i++)
        if (!_wcsnicmp(v[i], L"magnet:?", 8) && lstrlenW(v[i]) < (int)sizeof link - 1) {
            int k = 0;
            for (; v[i][k] > 32 && v[i][k] < 127 && v[i][k] != '"'; k++) link[k] = (char)v[i][k];
            link[v[i][k] ? 0 : k] = 0;
        }
    LocalFree(v);
}
int WINAPI wWinMain(HINSTANCE h, HINSTANCE q, LPWSTR line, int s) {
    BOOL quiet = wcsstr(line, L"--quiet") != NULL;
    HANDLE one = CreateMutexW(NULL, TRUE, L"Local\\MovieDateByRedouan");
    DWORD had = GetLastError();
    readLink();
    if (had == ERROR_ALREADY_EXISTS) {  // already in the tray: just open the page
        HWND o = NULL;
        for (int i = 0; i < 20 && !(o = FindWindowW(CLS, NULL)); i++) Sleep(100);
        if (o && wcsstr(line, L"--quit")) {
            DWORD pid;
            GetWindowThreadProcessId(o, &pid);
            HANDLE p = OpenProcess(SYNCHRONIZE, FALSE, pid);
            PostMessageW(o, WM_CLOSE, 0, 0);
            if (p) {
                WaitForSingleObject(p, 15000);
                CloseHandle(p);
            }
            return 0;
        }
        if (link[0]) {
            for (int i = 0; i < 40 && !ask(L"GET", L"/hello"); i++) Sleep(500);
            DWORD pid;
            if (o && ask2(L"POST", L"/link", link)) {
                GetWindowThreadProcessId(o, &pid);
                AllowSetForegroundWindow(pid);
                PostMessageW(o, WM_OPEN, 1, 0);
            }
            return 0;
        }
        if (o && !quiet) {
            DWORD pid;
            GetWindowThreadProcessId(o, &pid);
            AllowSetForegroundWindow(pid);
            PostMessageW(o, WM_OPEN, 0, 0);
        }
        return 0;
    }
    if (wcsstr(line, L"--quit") && !quiet) return 0;
    GetModuleFileNameW(NULL, self, MAX_PATH * 2);
    lstrcpyW(dir, self);
    *wcsrchr(dir, L'\\') = 0;
    wchar_t x[MAX_PATH * 2 + 40];
    wsprintfW(x, L"%s\\app\\node.exe", dir);
    if (GetFileAttributesW(x) == INVALID_FILE_ATTRIBUTES)
        return stop(L"Extract the whole Movie Date folder first, then open Movie Date from there.");
    if (ask(L"GET", L"/hello"))
        return quiet ? 0
                     : stop(L"An older Movie Date is still running. Close its black window, then open this one again.");
    HKEY k;
    if (!RegCreateKeyExW(HKEY_CURRENT_USER, OWNKEY, 0, NULL, 0, KEY_SET_VALUE, NULL, &k, NULL)) {
        RegSetValueExW(k, L"Folder", 0, REG_SZ, (BYTE *)dir, (lstrlenW(dir) + 1) * sizeof *dir);
        RegCloseKey(k);
    }                                // so the installer finds it
    if (startsUp()) setStart(TRUE);  // keeps working if the folder was moved
    DWORD n = GetEnvironmentVariableW(L"USERPROFILE", logf, MAX_PATH);
    if (n) {
        lstrcatW(logf, L"\\.movie-date");
        CreateDirectoryW(logf, NULL);
        lstrcatW(logf, L"\\log.txt");
        DeleteFileW(logf);
    }
    SetEnvironmentVariableW(L"NO_OPEN", L"1");
    SetEnvironmentVariableW(L"MOVIEDATE_TRAY", L"1");
    SetEnvironmentVariableW(L"PORT", L"8798");
    wsprintfW(x, L"%s\\cashed_movies", dir);
    CreateDirectoryW(x, NULL);
    SetEnvironmentVariableW(L"MOVIEDATE_LIBRARY", x);
    lstrcatW(x, L"\\.unfinished");
    CreateDirectoryW(x, NULL);
    SetFileAttributesW(x, FILE_ATTRIBUTE_HIDDEN);
    job = CreateJobObjectW(NULL, NULL);
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION l = {0};
    l.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    SetInformationJobObject(job, JobObjectExtendedLimitInformation, &l, sizeof l);
    WNDCLASSW c = {0};
    c.lpfnWndProc = onMessage;
    c.hInstance = h;
    c.lpszClassName = CLS;
    RegisterClassW(&c);
    taskbar = RegisterWindowMessageW(L"TaskbarCreated");
    CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
    win = CreateWindowExW(0, CLS, L"Movie Date", 0, 0, 0, 0, 0, NULL, NULL, h, NULL);
    wanted = !quiet;
    tray(NIM_ADD);
    if (!launch()) {
        Shell_NotifyIconW(NIM_DELETE, &ni);
        return stop(L"Movie Date couldn’t start. Your antivirus may have blocked node.exe in the app folder.");
    }
    MSG m;
    while (GetMessageW(&m, NULL, 0, 0) > 0) {
        TranslateMessage(&m);
        DispatchMessageW(&m);
    }
    CloseHandle(one);
    return 0;
}
