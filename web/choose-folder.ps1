# Windows 폴더 선택 창을 띄우고 고른 경로를 낸다. 취소하면 아무것도 내지 않는다.
# 준비를 마치고 기다리다가, 입력으로 처음에 보여줄 폴더(UTF-8 base64)를 한 줄 받으면 창을 띄운다.
# AVDICT_PID: 이 프로세스(서버)가 꺼지면 창도 닫는다.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

[ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IShellItem {
    void BindToHandler(IntPtr context, ref Guid handler, ref Guid id, out IntPtr result);
    void GetParent(out IShellItem parent);
    void GetDisplayName(uint kind, [MarshalAs(UnmanagedType.LPWStr)] out string name);
}

[ComImport, Guid("42F85136-DB7E-439C-85F1-E4075D135FC8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IFileDialog {
    [PreserveSig] int Show(IntPtr owner);
    void SetFileTypes(uint count, IntPtr types);
    void SetFileTypeIndex(uint index);
    void GetFileTypeIndex(out uint index);
    void Advise(IntPtr events, out uint cookie);
    void Unadvise(uint cookie);
    void SetOptions(uint options);
    void GetOptions(out uint options);
    void SetDefaultFolder(IShellItem folder);
    void SetFolder(IShellItem folder);
    void GetFolder(out IShellItem folder);
    void GetCurrentSelection(out IShellItem item);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
    void GetResult(out IShellItem item);
}

public static class FolderPicker {
    const uint PickFolders = 0x20, FileSystemOnly = 0x40, FileSystemPath = 0x80058000;
    const int Cancelled = unchecked((int)0x800704C7);

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern int SHCreateItemFromParsingName(string path, IntPtr context, ref Guid id, out IShellItem item);

    public static void ExitWith(int pid) {
        var server = System.Diagnostics.Process.GetProcessById(pid);
        new System.Threading.Thread(() => { server.WaitForExit(); Environment.Exit(0); }) { IsBackground = true }.Start();
    }

    public static string Show(IntPtr owner, string title, string start) {
        var dialog = (IFileDialog)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")));
        uint options;
        dialog.GetOptions(out options);
        dialog.SetOptions(options | PickFolders | FileSystemOnly);
        dialog.SetTitle(title);
        var id = typeof(IShellItem).GUID;
        IShellItem folder;
        if (!String.IsNullOrEmpty(start) && SHCreateItemFromParsingName(start, IntPtr.Zero, ref id, out folder) == 0) dialog.SetFolder(folder);
        int code = dialog.Show(owner);
        if (code == Cancelled) return null;
        Marshal.ThrowExceptionForHR(code);
        IShellItem item;
        dialog.GetResult(out item);
        string path;
        item.GetDisplayName(FileSystemPath, out path);
        return path;
    }
}
'@
[FolderPicker]::ExitWith([int]$env:AVDICT_PID)
$line = [Console]::In.ReadLine()
if ($null -eq $line) { exit }
$start = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line))
# 서버가 띄운 창은 브라우저 뒤에 숨을 수 있으므로, 항상 위에 있는 보이지 않는 창에 붙인다.
$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0; StartPosition = 'CenterScreen'; Width = 1; Height = 1; FormBorderStyle = 'None' }
$owner.Show()
$owner.Activate()
try {
    $path = [FolderPicker]::Show($owner.Handle, '품번 폴더가 들어 있는 상위 폴더를 선택하세요', $start)
    if ($path) { [Console]::Out.Write($path) }
} finally {
    $owner.Close()
}
