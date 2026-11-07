using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace UpdateManagerDesktop;

/// <summary>Windows closes child processes when the application exits, including abnormal exit.</summary>
internal sealed class ChildJob : IDisposable
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern SafeJobHandle CreateJobObjectW(IntPtr attributes, string? name);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool SetInformationJobObject(SafeJobHandle job, int kind, IntPtr info, uint length);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool AssignProcessToJobObject(SafeJobHandle job, IntPtr process);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool CloseHandle(IntPtr handle);
    internal sealed class SafeJobHandle : SafeHandleZeroOrMinusOneIsInvalid { private SafeJobHandle() : base(true) { } protected override bool ReleaseHandle() => CloseHandle(handle); }
    [StructLayout(LayoutKind.Sequential)] private struct BasicLimits { public long PerProcessUserTimeLimit, PerJobUserTimeLimit; public uint LimitFlags; public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize; public uint ActiveProcessLimit; public UIntPtr Affinity; public uint PriorityClass, SchedulingClass; }
    [StructLayout(LayoutKind.Sequential)] private struct IoCounters { public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount, ReadTransferCount, WriteTransferCount, OtherTransferCount; }
    [StructLayout(LayoutKind.Sequential)] private struct ExtendedLimits { public BasicLimits BasicLimitInformation; public IoCounters IoInfo; public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed; }
    private readonly SafeJobHandle handle;
    public ChildJob()
    {
        handle = CreateJobObjectW(IntPtr.Zero, null);
        if (handle.IsInvalid) throw new InvalidOperationException("JOB_UNAVAILABLE");
        var limits = new ExtendedLimits { BasicLimitInformation = new BasicLimits { LimitFlags = 0x2000 } };
        var size = Marshal.SizeOf<ExtendedLimits>(); var ptr = Marshal.AllocHGlobal(size);
        try { Marshal.StructureToPtr(limits, ptr, false); if (!SetInformationJobObject(handle, 9, ptr, (uint)size)) throw new InvalidOperationException("JOB_CONFIGURATION_FAILED"); }
        catch { handle.Dispose(); throw; }
        finally { Marshal.FreeHGlobal(ptr); }
    }
    public void Attach(System.Diagnostics.Process process) { if (!AssignProcessToJobObject(handle, process.Handle)) throw new InvalidOperationException("CHILD_ISOLATION_FAILED"); }
    public void Dispose() => handle.Dispose();
}
