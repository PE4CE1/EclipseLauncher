#include <windows.h>
#include <cstdio>
#include <string>
#include <vector>

namespace {
constexpr auto windowClass = L"CLOWNFISHVOICECHANGER";
constexpr auto windowTitle = L"Clownfish Voice Changer";
std::vector<std::string> received;

LRESULT CALLBACK receive(HWND window, UINT message, WPARAM w, LPARAM l) {
    if (message != WM_COPYDATA) return DefWindowProcW(window, message, w, l);
    const auto& packet = *reinterpret_cast<COPYDATASTRUCT*>(l);
    if (packet.dwData != 42 || !packet.lpData || packet.cbData > 30) return FALSE;
    received.emplace_back(static_cast<const char*>(packet.lpData), packet.cbData);
    return TRUE;
}

bool runHelper(const wchar_t* executable, const wchar_t* arguments, DWORD expectedExit = 0) {
    std::wstring command = L"\"" + std::wstring(executable) + L"\" " + arguments;
    STARTUPINFOW startup{};
    startup.cb = sizeof(startup);
    PROCESS_INFORMATION child{};
    if (!CreateProcessW(executable, command.data(), nullptr, nullptr, FALSE, CREATE_NO_WINDOW, nullptr, nullptr, &startup, &child)) return false;
    CloseHandle(child.hThread);
    const auto deadline = GetTickCount64() + 4000;
    DWORD code = STILL_ACTIVE;
    while (GetTickCount64() < deadline) {
        const auto wait = MsgWaitForMultipleObjects(1, &child.hProcess, FALSE, 100, QS_ALLINPUT);
        if (wait == WAIT_OBJECT_0) { GetExitCodeProcess(child.hProcess, &code); break; }
        MSG message;
        while (PeekMessageW(&message, nullptr, 0, 0, PM_REMOVE)) DispatchMessageW(&message);
    }
    CloseHandle(child.hProcess);
    return code == expectedExit;
}
}

int wmain(int argc, wchar_t** argv) {
    if (argc != 2) return 1;
    if (FindWindowW(windowClass, windowTitle)) {
        std::puts("Skipping fake companion test while the real Clownfish app is running.");
        return 0;
    }
    if (!runHelper(argv[1], L"status", 2)) return 2;

    const auto instance = GetModuleHandleW(nullptr);
    WNDCLASSW registration{};
    registration.lpfnWndProc = receive;
    registration.hInstance = instance;
    registration.lpszClassName = windowClass;
    if (!RegisterClassW(&registration)) return 3;
    const auto window = CreateWindowExW(0, windowClass, windowTitle, WS_OVERLAPPED, 0, 0, 1, 1, nullptr, nullptr, instance, nullptr);
    if (!window) return 4;

    const bool complete = runHelper(argv[1], L"status")
        && runHelper(argv[1], L"set 8")
        && runHelper(argv[1], L"set 13 -4.25")
        && runHelper(argv[1], L"set 14")
        && runHelper(argv[1], L"set 0")
        && runHelper(argv[1], L"set 13 16", 1)
        && runHelper(argv[1], L"set 15", 1);
    DestroyWindow(window);
    const std::vector<std::string> expected{"3|8", "2|1", "3|13|-4.25", "2|1", "3|14", "2|1", "3|0"};
    if (!complete || received != expected) return 5;
    std::puts("Verified Clownfish commands through a separate Windows process.");
    return 0;
}
