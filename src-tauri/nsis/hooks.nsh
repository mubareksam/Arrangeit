; ArrangeIt installer hooks — spliced into Tauri's NSIS template.
;
; Two jobs:
;   1. Put "Arrange with ArrangeIt" on the Explorer context menu of any folder,
;      and on the folder background. The app reads the folder from its command
;      line, so no extra tooling is involved.
;   2. Tell the shell that the icons changed. Without this, Explorer keeps
;      serving the *previous* version's taskbar and desktop icon from its icon
;      cache — which looks exactly like the new logo never shipped.

!macro NSIS_HOOK_POSTINSTALL
  ; ---- Explorer integration (machine-wide; perMachine install is elevated) ----
  WriteRegStr HKLM "Software\Classes\Directory\shell\ArrangeIt" "" "Arrange with ArrangeIt"
  WriteRegStr HKLM "Software\Classes\Directory\shell\ArrangeIt" "Icon" '"$INSTDIR\ArrangeIt.exe",0'
  WriteRegStr HKLM "Software\Classes\Directory\shell\ArrangeIt\command" "" '"$INSTDIR\ArrangeIt.exe" "%1"'

  ; Also on the empty background inside a folder ("Arrange this folder").
  WriteRegStr HKLM "Software\Classes\Directory\Background\shell\ArrangeIt" "" "Arrange this folder with ArrangeIt"
  WriteRegStr HKLM "Software\Classes\Directory\Background\shell\ArrangeIt" "Icon" '"$INSTDIR\ArrangeIt.exe",0'
  WriteRegStr HKLM "Software\Classes\Directory\Background\shell\ArrangeIt\command" "" '"$INSTDIR\ArrangeIt.exe" "%V"'

  ; ---- Drop the stale icon ---------------------------------------------------
  ; SHCNE_UPDATEDIR (0x00001000) with SHCNF_PATHW (0x0005) makes the shell
  ; re-read $INSTDIR; SHCNE_ASSOCCHANGED (0x08000000) rebuilds the menu entries.
  System::Call 'shell32::SHChangeNotify(i 0x00001000, i 0x0005, w "$INSTDIR", i 0)'
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
  ; Flushes the icon cache itself (Windows 8+); harmless if missing.
  nsExec::Exec 'ie4uinit.exe -show'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey HKLM "Software\Classes\Directory\shell\ArrangeIt"
  DeleteRegKey HKLM "Software\Classes\Directory\Background\shell\ArrangeIt"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend
