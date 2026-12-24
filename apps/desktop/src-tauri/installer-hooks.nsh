; Until version 0.15 the program was called QuickAssist AI and had a folder of its own. It is replaced here.
; Settings and the sign-in belong to the identifier, which is still the same, so they stay.
!macro NSIS_HOOK_POSTINSTALL
  Push $0
  Push $1
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\QuickAssist AI" "UninstallString"
  ${If} $0 != ""
    ReadRegStr $1 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "QuickAssist AI"
    ${If} $1 != ""
      WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}" "$INSTDIR\${MAINBINARYNAME}.exe"
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "QuickAssist AI"
    ${EndIf}
    ExecWait '$0 /S'
  ${EndIf}
  Pop $1
  Pop $0
!macroend
