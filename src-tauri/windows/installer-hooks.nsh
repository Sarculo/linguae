!macro NSIS_HOOK_PREUNINSTALL
  Delete "$INSTDIR\linguae-tauri.exe"
  Delete "$INSTDIR\linguae.exe"
  SetOutPath "$TEMP"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  SetOutPath "$TEMP"
  Delete /REBOOTOK "$INSTDIR\Linguae.exe"
  Delete /REBOOTOK "$INSTDIR\linguae-tauri.exe"
  Delete /REBOOTOK "$INSTDIR\linguae.exe"
  RMDir "$INSTDIR"
!macroend
