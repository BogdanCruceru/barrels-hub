Option Explicit
Dim shell, fso, folder, command
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
folder = fso.GetParentFolderName(WScript.ScriptFullName)
command = "node.exe " & Chr(34) & fso.BuildPath(folder, "launcher-graphical.cjs") & Chr(34)
shell.Run command, 0, False
