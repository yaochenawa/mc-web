# Web Minecraft 联机 · 一键启动
# 关闭本窗口（点右上角 × 或 Ctrl+C）→ 服务器与穿透进程全部自动结束

[CmdletBinding()]
param([int]$Port = 8080)

$ErrorActionPreference = 'Stop'
try { $Host.UI.RawUI.WindowTitle = 'Web Minecraft 联机 — 关闭本窗口即全部停止' } catch {}
Set-Location $PSScriptRoot

# ---------------------------------------------------------------- 进程看守
# 用 Windows 作业对象(Job Object)绑定子进程：本进程一退出，子进程被系统连同杀掉。
# 这样点窗口右上角 × 关掉窗口时，node 和 ssh 都不会残留。
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class ProcGuard
{
    [StructLayout(LayoutKind.Sequential)]
    private struct BASIC_LIMIT
    {
        public long PerProcessUserTimeLimit;
        public long PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize;
        public UIntPtr MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass;
        public uint SchedulingClass;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct IO_COUNTERS
    {
        public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount;
        public ulong ReadTransferCount, WriteTransferCount, OtherTransferCount;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct EXT_LIMIT
    {
        public BASIC_LIMIT Basic;
        public IO_COUNTERS Io;
        public UIntPtr ProcessMemoryLimit;
        public UIntPtr JobMemoryLimit;
        public UIntPtr PeakProcessMemoryUsed;
        public UIntPtr PeakJobMemoryUsed;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr CreateJobObject(IntPtr attr, string name);
    [DllImport("kernel32.dll")]
    private static extern bool SetInformationJobObject(IntPtr job, int cls, IntPtr info, uint len);
    [DllImport("kernel32.dll")]
    private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr proc);

    private static IntPtr _job = IntPtr.Zero;

    public static bool Init()
    {
        _job = CreateJobObject(IntPtr.Zero, null);
        if (_job == IntPtr.Zero) return false;
        EXT_LIMIT info = new EXT_LIMIT();
        info.Basic.LimitFlags = 0x2000;             // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        int len = Marshal.SizeOf(info);
        IntPtr p = Marshal.AllocHGlobal(len);
        Marshal.StructureToPtr(info, p, false);
        bool ok = SetInformationJobObject(_job, 9, p, (uint)len);  // ExtendedLimitInformation
        Marshal.FreeHGlobal(p);
        return ok;
    }

    public static bool Add(IntPtr handle)
    {
        if (_job == IntPtr.Zero || handle == IntPtr.Zero) return false;
        return AssignProcessToJobObject(_job, handle);
    }
}
'@

$guardOk = $false
try { $guardOk = [ProcGuard]::Init() } catch { $guardOk = $false }

function Protect($proc) {
  if (-not $guardOk) { return }
  try { [ProcGuard]::Add($proc.Handle) | Out-Null } catch {}
}

function Stop-Listener($p) {
  Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
}

$node = $null
$ssh = $null

try {
  Write-Host ''
  Write-Host '  ⛏  Web Minecraft 联机版' -ForegroundColor Green
  Write-Host '  ─────────────────────────────────────────────' -ForegroundColor DarkGray
  if (-not $guardOk) { Write-Host '  [警告] 进程看守初始化失败，关闭窗口请用 Ctrl+C' -ForegroundColor Yellow }

  # 1) 清掉上次残留
  Stop-Listener $Port
  Start-Sleep -Milliseconds 400

  # 2) 本地服务器
  Write-Host '  [1/2] 启动本地服务器 ...' -ForegroundColor Cyan
  $node = Start-Process node -ArgumentList 'server.js' -WorkingDirectory $PSScriptRoot -PassThru -NoNewWindow
  Protect $node
  $ready = $false
  for ($i = 0; $i -lt 40; $i++) {
    if ($node.HasExited) { break }
    try {
      Invoke-WebRequest "http://127.0.0.1:$Port/health" -UseBasicParsing -TimeoutSec 2 | Out-Null
      $ready = $true; break
    } catch { Start-Sleep -Milliseconds 250 }
  }
  if (-not $ready) { throw "本地服务器启动失败（端口 $Port 被占用或 node 未安装）" }
  Write-Host "        本地地址 : http://localhost:$Port" -ForegroundColor Gray

  # 3) 公网穿透（断了自动重连）
  $errLog = Join-Path $env:TEMP 'mcweb-tunnel.err.log'
  $outLog = Join-Path $env:TEMP 'mcweb-tunnel.out.log'
  $round = 0
  $lastUrl = $null

  while (-not $node.HasExited) {
    $round++
    Write-Host ''
    Write-Host "  [2/2] 建立公网穿透 ... (第 $round 次)" -ForegroundColor Cyan
    Remove-Item $errLog, $outLog -ErrorAction SilentlyContinue

    $ssh = Start-Process ssh -PassThru -NoNewWindow -RedirectStandardError $errLog -RedirectStandardOutput $outLog `
      -ArgumentList @('-T', '-o', 'StrictHostKeyChecking=no', '-o', 'ServerAliveInterval=20',
                      '-o', 'ExitOnForwardFailure=yes', '-R', "80:localhost:$Port", 'nokey@localhost.run')
    Protect $ssh

    # ssh 的输出可能落在 stdout 也可能落在 stderr，两处都盯着
    $posMap = @{}
    while (-not $ssh.HasExited -and -not $node.HasExited) {
      Start-Sleep -Milliseconds 400
      foreach ($f in @($outLog, $errLog)) {
        if (-not (Test-Path $f)) { continue }
        $txt = Get-Content $f -Raw -ErrorAction SilentlyContinue
        if (-not $txt) { continue }
        $prev = 0; if ($posMap.ContainsKey($f)) { $prev = $posMap[$f] }
        if ($txt.Length -le $prev) { continue }
        $new = $txt.Substring($prev); $posMap[$f] = $txt.Length
        $m = [regex]::Match($new, 'https://[a-z0-9\-]+\.lhr\.life')
        if ($m.Success -and $m.Value -ne $lastUrl) {
          $lastUrl = $m.Value
          Write-Host ''
          Write-Host '  ╔══════════════════════════════════════════════════════╗' -ForegroundColor Green
          Write-Host '  ║            公 网 地 址（发给朋友即可一起玩）          ║' -ForegroundColor Green
          Write-Host "  ║   $lastUrl" -ForegroundColor Yellow
          Write-Host '  ╚══════════════════════════════════════════════════════╝' -ForegroundColor Green
          Write-Host ''
        }
      }
    }

    if ($node.HasExited) { break }
    Write-Host ''
    Write-Host '  穿透连接断开，5 秒后自动重连（公网地址会变）...' -ForegroundColor DarkYellow
    Start-Sleep -Seconds 5
    if ($round -ge 20) { Write-Host '  重连次数过多，退出。' -ForegroundColor Red; break }
  }
}
finally {
  Write-Host ''
  Write-Host '  正在关闭服务器与穿透 ...' -ForegroundColor DarkYellow
  foreach ($p in @($ssh, $node)) {
    if ($p) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
  }
  Stop-Listener $Port
  Write-Host '  已全部停止。' -ForegroundColor Red
}
