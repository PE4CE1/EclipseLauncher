#include <windows.h>
#include <cmath>
#include <cstdio>
#include <cwchar>

namespace {
constexpr int ClownfishMissing = 2;
constexpr int ClownfishUnreachable = 3;

bool sendCommand(HWND window, const char* command, DWORD length) {
    COPYDATASTRUCT packet{42, length, const_cast<char*>(command)};
    DWORD_PTR response = 0;
    // The Control API does not specify a result payload. A successful send means delivery.
    return SendMessageTimeoutW(window, WM_COPYDATA, 0, reinterpret_cast<LPARAM>(&packet),
                               SMTO_ABORTIFHUNG | SMTO_ERRORONEXIT, 800, &response) != 0;
}

bool setEffect(HWND window, int preset, double pitch) {
    char command[32];
    const int length = preset == 13 ? std::snprintf(command, sizeof(command), "3|13|%.2f", pitch)
                                    : std::snprintf(command, sizeof(command), "3|%d", preset);
    if (length <= 0 || static_cast<std::size_t>(length) >= sizeof(command)) return false;
    if (!sendCommand(window, command, static_cast<DWORD>(length))) return false;
    if (preset == 0 || sendCommand(window, "2|1", 3)) return true;
    sendCommand(window, "3|0", 3);
    return false;
}
}

int wmain(int argc, wchar_t** argv) {
    const bool status = argc == 2 && std::wcscmp(argv[1], L"status") == 0;
    if (!status && (argc < 3 || argc > 4 || std::wcscmp(argv[1], L"set") != 0)) return 1;

    int preset = 0;
    double pitch = 0.0;
    if (!status) {
        wchar_t* end = nullptr;
        const long value = std::wcstol(argv[2], &end, 10);
        if (end == argv[2] || *end || value < 0 || value > 14 || (value == 13 ? argc != 4 : argc != 3)) return 1;
        preset = static_cast<int>(value);
        if (preset == 13) {
            pitch = std::wcstod(argv[3], &end);
            if (end == argv[3] || *end || !std::isfinite(pitch) || pitch < -15.0 || pitch > 15.0) return 1;
        }
    }

    const HWND window = FindWindowW(L"CLOWNFISHVOICECHANGER", L"Clownfish Voice Changer");
    DWORD processId = 0;
    if (!window || !GetWindowThreadProcessId(window, &processId) || !processId) return ClownfishMissing;
    if (!status && !setEffect(window, preset, pitch)) return ClownfishUnreachable;
    std::printf("%lu\n", processId);
    return 0;
}
