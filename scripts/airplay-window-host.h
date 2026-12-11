// GStreamer draws into this child of Eclipse's player window without copying frames.
static HWND eclipse_airplay_video_host;
static HWND eclipse_airplay_player;
static HANDLE eclipse_airplay_host_ready;
static unsigned int eclipse_airplay_toolbar_dip;
static int eclipse_airplay_volume_width, eclipse_airplay_volume_height, eclipse_airplay_volume_inset, eclipse_airplay_volume_radius;
static bool eclipse_airplay_volume_open;
enum { ECLIPSE_AIRPLAY_LAYOUT = WM_APP + 1, ECLIPSE_AIRPLAY_HIDE, ECLIPSE_AIRPLAY_VOLUME_PANEL };

static void eclipse_airplay_clip_video(HWND window, int width, int height, int dpi) {
    static int clipped_width, clipped_height, clipped_dpi;
    if (!eclipse_airplay_volume_open || !eclipse_airplay_volume_width) {
        if (clipped_width && SetWindowRgn(window, NULL, TRUE)) clipped_width = 0;
        return;
    }
    if (width == clipped_width && height == clipped_height && dpi == clipped_dpi) return;

    // The native video sits in front of Chromium. Leave the panel's footprint to Eclipse.
    const int right = width - MulDiv(eclipse_airplay_volume_inset, dpi, 96);
    const int left = right - MulDiv(eclipse_airplay_volume_width, dpi, 96);
    const int bottom = MulDiv(eclipse_airplay_volume_height, dpi, 96);
    const int radius = MulDiv(eclipse_airplay_volume_radius, dpi, 96);
    HRGN video = CreateRectRgn(0, 0, width, height);
    HRGN panel = CreateRoundRectRgn(left, -radius, right, bottom, 2 * radius, 2 * radius);
    if (video && panel && CombineRgn(video, video, panel, RGN_DIFF) != ERROR && SetWindowRgn(window, video, TRUE)) {
        clipped_width = width;
        clipped_height = height;
        clipped_dpi = dpi;
    } else if (video) {
        DeleteObject(video);
    }
    if (panel) DeleteObject(panel);
}

static LRESULT CALLBACK eclipse_airplay_window_proc(HWND window, UINT message, WPARAM wparam, LPARAM lparam) {
    if (message == ECLIPSE_AIRPLAY_LAYOUT) {
        RECT bounds;
        if (GetClientRect(eclipse_airplay_player, &bounds)) {
            const int dpi = GetDpiForWindow(eclipse_airplay_player);
            const int top = MulDiv(eclipse_airplay_toolbar_dip, dpi, 96);
            if (bounds.bottom > top) {
                eclipse_airplay_clip_video(window, bounds.right, bounds.bottom - top, dpi);
                // Chromium adds its compositor children after this window is created.
                SetWindowPos(window, HWND_TOP, 0, top, bounds.right, bounds.bottom - top,
                             SWP_NOACTIVATE | SWP_SHOWWINDOW);
            }
        }
        return 0;
    }
    if (message == ECLIPSE_AIRPLAY_VOLUME_PANEL) {
        eclipse_airplay_volume_open = wparam != 0;
        RECT bounds;
        if (GetClientRect(window, &bounds)) {
            eclipse_airplay_clip_video(window, bounds.right, bounds.bottom, GetDpiForWindow(eclipse_airplay_player));
        }
        return 0;
    }
    if (message == ECLIPSE_AIRPLAY_HIDE) {
        ShowWindow(window, SW_HIDE);
        return 0;
    }
    if (message == WM_DESTROY) PostQuitMessage(0);
    return DefWindowProcW(window, message, wparam, lparam);
}

static DWORD WINAPI eclipse_airplay_video_thread(LPVOID unused) {
    SetThreadDpiAwarenessContext(GetWindowDpiAwarenessContext(eclipse_airplay_player));
    const wchar_t classname[] = L"EclipseAirPlayVideoHost";
    WNDCLASSW window_class = {};
    window_class.lpfnWndProc = eclipse_airplay_window_proc;
    window_class.hInstance = GetModuleHandleW(NULL);
    window_class.lpszClassName = classname;
    window_class.hbrBackground = (HBRUSH) GetStockObject(BLACK_BRUSH);
    if (RegisterClassW(&window_class)) {
        eclipse_airplay_video_host = CreateWindowExW(0, classname, L"", WS_CHILD | WS_CLIPSIBLINGS | WS_CLIPCHILDREN,
            0, 0, 1, 1, eclipse_airplay_player, NULL, window_class.hInstance, NULL);
        if (eclipse_airplay_video_host) {
            SendMessageW(eclipse_airplay_video_host, ECLIPSE_AIRPLAY_LAYOUT, 0, 0);
            video_renderer_set_window_handle((uintptr_t) eclipse_airplay_video_host);
        }
    }
    SetEvent(eclipse_airplay_host_ready);
    if (!eclipse_airplay_video_host) return 1;
    MSG message;
    while (GetMessageW(&message, NULL, 0, 0) > 0) DispatchMessageW(&message);
    return 0;
}

static bool eclipse_airplay_create_video_host(void) {
    const char *handle = g_getenv("ECLIPSE_AIRPLAY_HOST");
    if (!handle || !*handle) return true;
    eclipse_airplay_player = (HWND) (uintptr_t) g_ascii_strtoull(handle, NULL, 10);
    const char *toolbar = g_getenv("ECLIPSE_AIRPLAY_TOOLBAR");
    if (toolbar) eclipse_airplay_toolbar_dip = (unsigned int) g_ascii_strtoull(toolbar, NULL, 10);
    const char *panel = g_getenv("ECLIPSE_AIRPLAY_VOLUME_PANEL");
    if (panel && sscanf(panel, "%d %d %d %d", &eclipse_airplay_volume_width, &eclipse_airplay_volume_height,
                        &eclipse_airplay_volume_inset, &eclipse_airplay_volume_radius) != 4) eclipse_airplay_volume_width = 0;
    if (!IsWindow(eclipse_airplay_player) || eclipse_airplay_toolbar_dip > 96) return false;

    eclipse_airplay_host_ready = CreateEventW(NULL, TRUE, FALSE, NULL);
    if (!eclipse_airplay_host_ready) return false;
    HANDLE thread = CreateThread(NULL, 0, eclipse_airplay_video_thread, NULL, 0, NULL);
    if (!thread) return false;
    CloseHandle(thread);
    if (WaitForSingleObject(eclipse_airplay_host_ready, 4000) != WAIT_OBJECT_0) return false;
    CloseHandle(eclipse_airplay_host_ready);
    return eclipse_airplay_video_host != NULL;
}

static void eclipse_airplay_video_command(const char *command) {
    if (!eclipse_airplay_video_host) return;
    if (!strcmp(command, "layout\n")) PostMessageW(eclipse_airplay_video_host, ECLIPSE_AIRPLAY_LAYOUT, 0, 0);
    if (!strcmp(command, "hide\n")) PostMessageW(eclipse_airplay_video_host, ECLIPSE_AIRPLAY_HIDE, 0, 0);
    if (!strcmp(command, "volume-panel open\n")) PostMessageW(eclipse_airplay_video_host, ECLIPSE_AIRPLAY_VOLUME_PANEL, 1, 0);
    if (!strcmp(command, "volume-panel close\n")) PostMessageW(eclipse_airplay_video_host, ECLIPSE_AIRPLAY_VOLUME_PANEL, 0, 0);
}
