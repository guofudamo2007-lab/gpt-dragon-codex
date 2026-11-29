using System;
using System.Runtime.InteropServices;

// Physical desktop coordinates can be negative. WPF does its own DIP conversion
// for the character and overlays; only placement crosses the Win32 boundary.
public static class DragonDesktop {
    [StructLayout(LayoutKind.Sequential)]
    public struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr z, int x, int y, int w, int height, uint flags);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hwnd, int index);
    [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr hwnd, int index, int value);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    public static void EnableMonitorDpi() {
        try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) {}
    }
    public static void ClickThrough(IntPtr handle, bool enabled) {
        int styles = GetWindowLong(handle, -20);
        SetWindowLong(handle, -20, enabled ? styles | 0x20 : styles & ~0x20);
    }
    public static int Snap(int value, int size, int low, int high, int margin) {
        int last = Math.Max(low, high - size);
        if (value <= low + margin) return low;
        if (value >= last - margin) return last;
        return value;
    }
    public static void Move(IntPtr handle, int x, int y) {
        SetWindowPos(handle, IntPtr.Zero, x, y, 0, 0, 0x15);
    }
}
