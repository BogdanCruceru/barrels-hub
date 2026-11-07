Option Explicit
Dim fso, shell, here, root, folder, sdkRoot, count, exePath, bridgePath, installedDotnet, taskEnvironment
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
here = fso.GetParentFolderName(WScript.ScriptFullName)
root = fso.GetParentFolderName(fso.GetParentFolderName(here))
exePath = fso.BuildPath(here, "bin\Debug\net10.0-windows\UpdateManagerDesktop.exe")
bridgePath = fso.BuildPath(root, "apps\api\dist\update-manager\desktop-status-bridge.js")
If Not fso.FileExists(exePath) Or Not fso.FileExists(bridgePath) Then
  MsgBox "Build-ul desktop sau bridge-ul API lipseste. Consulta documentatia locala.", 16, "Update Manager"
  WScript.Quit 1
End If
count = 0
For Each folder In fso.GetFolder(root).SubFolders
  If Left(folder.Name, 13) = ".desktop-sdk-" Then
    If fso.FileExists(fso.BuildPath(folder.Path, "sdk\dotnet.exe")) Then
      sdkRoot = fso.BuildPath(folder.Path, "sdk")
      count = count + 1
    End If
  End If
Next
If count > 1 Then
  MsgBox "Mai multe SDK-uri locale au fost gasite. Nu se poate selecta automat unul sigur.", 16, "Update Manager"
  WScript.Quit 1
End If
If count = 0 Then
  installedDotnet = fso.BuildPath(shell.ExpandEnvironmentStrings("%ProgramFiles%"), "dotnet\dotnet.exe")
  If Not fso.FileExists(installedDotnet) Then
    MsgBox "Runtime-ul .NET nu este disponibil. Consulta documentatia locala.", 16, "Update Manager"
    WScript.Quit 1
  End If
Else
  Set taskEnvironment = shell.Environment("PROCESS")
  taskEnvironment("DOTNET_ROOT") = sdkRoot
End If
If WScript.Arguments.Count > 0 Then
  If WScript.Arguments.Count = 1 And WScript.Arguments(0) = "--check" Then
    WScript.Echo "LAUNCHER_PREFLIGHT_OK"
    WScript.Quit 0
  End If
  WScript.Quit 1
End If
shell.CurrentDirectory = root
shell.Run Chr(34) & exePath & Chr(34), 1, False
