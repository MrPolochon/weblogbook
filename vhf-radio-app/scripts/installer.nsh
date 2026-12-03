!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Bienvenue dans VHF Radio"
  !define MUI_WELCOMEPAGE_TEXT "Cet assistant installe VHF Radio et crée ses raccourcis sur le Bureau et dans le menu Démarrer.$\r$\n$\r$\nVous pouvez choisir le dossier d’installation. Pour réparer une installation existante, relancez simplement cet assistant."
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customInstall
  # electron-builder preserves existing shortcuts during updates, even when
  # their target is broken. Recreate our own links after the EXE is installed.
  SetOutPath "$INSTDIR"
  !ifndef DO_NOT_CREATE_START_MENU_SHORTCUT
    !insertmacro createMenuDirectory
    Delete "$newStartMenuLink"
    CreateShortCut "$newStartMenuLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
    ClearErrors
    WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
  !endif
  !ifndef DO_NOT_CREATE_DESKTOP_SHORTCUT
    ${ifNot} ${isNoDesktopShortcut}
      Delete "$newDesktopLink"
      CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      ClearErrors
      WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
    ${endIf}
  !endif
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
!macroend
