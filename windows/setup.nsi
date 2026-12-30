; Movie Date installer. For this Windows user only, so no admin rights are needed.
; Quiet use: MovieDate-Setup.exe /S [/STARTUP] [/MAGNET] [/D=C:\folder]
Unicode true
ManifestDPIAware true
!include MUI2.nsh
!include FileFunc.nsh
!include LogicLib.nsh
!define VERSION "2.11"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Movie Date"
!define RUNKEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define CLASS "Software\Classes"
Name "Movie Date"
BrandingText "Movie Date by Redouan ${VERSION}"
OutFile "${OUT}\MovieDate-Setup.exe"
RequestExecutionLevel user
SetCompressor /SOLID lzma
InstallDir ""
VIProductVersion "2.11.0.0"
VIAddVersionKey "ProductName" "Movie Date"
VIAddVersionKey "FileDescription" "Movie Date Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Redouan"
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEFINISHPAGE_BITMAP "side.bmp"
Var Target ; the folder checkFolder settled on. The folder page overwrites $INSTDIR itself.
!define MUI_DIRECTORYPAGE_TEXT_TOP "Choose where to keep Movie Date. Your movies are saved here too, in a folder called cashed_movies, so pick a drive with space. If you already have Movie Date, choose its folder to update it."
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE checkFolder
!insertmacro MUI_PAGE_DIRECTORY
!define MUI_COMPONENTSPAGE_NODESC
!insertmacro MUI_PAGE_COMPONENTS
!define MUI_PAGE_CUSTOMFUNCTION_PRE useFolder
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "Movie Date is ready"
!define MUI_FINISHPAGE_TEXT "It keeps running next to the clock after you close its window. Right-click the icon there to quit."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Movie Date.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open Movie Date now"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; Closes a running Movie Date, then makes sure its files can be replaced.
!macro closeApp un
Function ${un}closeApp
  InitPluginsDir
  File "/oname=$PLUGINSDIR\md.exe" "${APP}\Movie Date.exe"
  ExecWait '"$PLUGINSDIR\md.exe" --quit'
  StrCpy $R1 0
  again:
  ${IfNot} ${FileExists} "$INSTDIR\app\node.exe"
    Return
  ${EndIf}
  ClearErrors
  FileOpen $R0 "$INSTDIR\app\node.exe" a
  ${IfNot} ${Errors}
    FileClose $R0
    Return
  ${EndIf}
  IntOp $R1 $R1 + 1
  ${If} $R1 < 8
    Sleep 500
    Goto again
  ${EndIf}
  StrCpy $R1 0
  MessageBox MB_RETRYCANCEL|MB_ICONINFORMATION "Movie Date is still running. If it has a black window, close it, then choose Retry." /SD IDCANCEL IDRETRY again
  SetErrorLevel 2
  Abort "Movie Date is still running."
FunctionEnd
!macroend
!insertmacro closeApp ""
!insertmacro closeApp "un."

; Never fill a drive or a folder that holds other things: add a folder of our own.
Function checkFolder
  ${GetFileAttributes} "$INSTDIR" "DIRECTORY" $R0
  ${GetParent} "$INSTDIR" $R1
  ${If} $R1 == ""
    StrCpy $R2 1
  ${ElseIf} ${FileExists} "$INSTDIR\app\helper.cjs"
    StrCpy $R2 0
  ${ElseIf} ${FileExists} "$INSTDIR\MovieDate\app\helper.cjs"
    StrCpy $INSTDIR "$INSTDIR\MovieDate"
    StrCpy $R2 0
  ${Else}
    StrCpy $R2 0
    ${If} $R0 == 1
      ${DirState} "$INSTDIR" $R3
      ${If} $R3 == 1
        StrCpy $R2 1
      ${EndIf}
    ${EndIf}
  ${EndIf}
  ${If} $R2 == 1
    StrLen $R4 "$INSTDIR"
    StrCpy $R5 "$INSTDIR" 1 -1
    ${If} $R5 == "\"
      StrCpy $R6 $INSTDIR
      StrCpy $INSTDIR "$R6Movie Date"
    ${Else}
      StrCpy $INSTDIR "$INSTDIR\Movie Date"
    ${EndIf}
  ${EndIf}
  ClearErrors
  CreateDirectory "$INSTDIR"
  FileOpen $R0 "$INSTDIR\.check" w
  ${If} ${Errors}
    MessageBox MB_OK|MB_ICONINFORMATION "Windows won't let Movie Date save files in that folder. Choose another one." /SD IDOK
    Abort
  ${EndIf}
  FileClose $R0
  Delete "$INSTDIR\.check"
  StrCpy $Target $INSTDIR
FunctionEnd
Function useFolder
  ${If} $Target != ""
    StrCpy $INSTDIR $Target
  ${EndIf}
FunctionEnd

Section "Movie Date" MAIN
  SectionIn RO
  Call closeApp
  SetOverwrite on
  SetOutPath "$INSTDIR\app"
  File "${APP}\app\node.exe"
  File "${APP}\app\ffmpeg.exe"
  File "${APP}\app\helper.cjs"
  File "${APP}\app\index.html"
  File "${APP}\app\WebView2Loader.dll"
  SetOutPath "$INSTDIR"
  File "${APP}\Movie Date.exe"
  File "${APP}\README.txt"
  Delete "$INSTDIR\Start Movie Date.bat"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\Movie Date.lnk" "$INSTDIR\Movie Date.exe"
  WriteRegStr HKCU "Software\Movie Date" "Folder" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "Movie Date"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "Redouan"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\Movie Date.exe"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" 172000
SectionEnd
Section "Desktop shortcut" DESK
  CreateShortcut "$DESKTOP\Movie Date.lnk" "$INSTDIR\Movie Date.exe"
SectionEnd
Section /o "Start with Windows" STARTUP
  WriteRegStr HKCU "${RUNKEY}" "Movie Date" '"$INSTDIR\Movie Date.exe" --quiet'
SectionEnd
Section /o "Open magnet links in Movie Date" MAGNET
  ReadRegStr $R0 HKCU "${CLASS}\magnet\shell\open\command" ""
  ReadRegStr $R1 HKCU "Software\Movie Date" "Magnet"
  ${If} $R1 == ""
    WriteRegStr HKCU "Software\Movie Date" "MagnetBefore" "$R0"
  ${EndIf}
  WriteRegStr HKCU "Software\Movie Date" "Magnet" "1"
  WriteRegStr HKCU "${CLASS}\MovieDate.magnet" "" "Magnet link"
  WriteRegStr HKCU "${CLASS}\MovieDate.magnet" "URL Protocol" ""
  WriteRegStr HKCU "${CLASS}\MovieDate.magnet\DefaultIcon" "" "$INSTDIR\Movie Date.exe,0"
  WriteRegStr HKCU "${CLASS}\MovieDate.magnet\shell\open\command" "" '"$INSTDIR\Movie Date.exe" "%1"'
  WriteRegStr HKCU "${CLASS}\magnet" "" "URL:magnet"
  WriteRegStr HKCU "${CLASS}\magnet" "URL Protocol" ""
  WriteRegStr HKCU "${CLASS}\magnet\shell\open\command" "" '"$INSTDIR\Movie Date.exe" "%1"'
  WriteRegStr HKCU "Software\Movie Date\Capabilities" "ApplicationName" "Movie Date"
  WriteRegStr HKCU "Software\Movie Date\Capabilities" "ApplicationDescription" "Watch movies together"
  WriteRegStr HKCU "Software\Movie Date\Capabilities\URLAssociations" "magnet" "MovieDate.magnet"
  WriteRegStr HKCU "Software\RegisteredApplications" "Movie Date" "Software\Movie Date\Capabilities"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd

Function .onInit
  ReadRegStr $R0 HKCU "Software\Movie Date" "Folder"
  ${If} $INSTDIR == ""
    ${If} $R0 != ""
    ${AndIf} ${FileExists} "$R0\app\helper.cjs"
      StrCpy $INSTDIR "$R0"
    ${Else}
      StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Movie Date"
    ${EndIf}
  ${EndIf}
  ; an update keeps the choices made before
  ReadRegStr $R1 HKCU "${RUNKEY}" "Movie Date"
  ${GetParameters} $R3
  ClearErrors
  ${GetOptions} $R3 "/STARTUP" $R4
  ${IfNot} ${Errors}
    StrCpy $R1 1
  ${EndIf}
  ${If} $R1 != ""
    !insertmacro SelectSection ${STARTUP}
  ${EndIf}
  ReadRegStr $R2 HKCU "Software\Movie Date" "Magnet"
  ClearErrors
  ${GetOptions} $R3 "/MAGNET" $R4
  ${IfNot} ${Errors}
    StrCpy $R2 1
  ${EndIf}
  ${If} $R2 != ""
    !insertmacro SelectSection ${MAGNET}
  ${EndIf}
  ${If} ${FileExists} "$R0\Uninstall.exe"
  ${AndIfNot} ${FileExists} "$DESKTOP\Movie Date.lnk"
    !insertmacro UnselectSection ${DESK}
  ${EndIf}
FunctionEnd
; Unticking on an update turns it off again.
Section "-off"
  ${IfNot} ${SectionIsSelected} ${STARTUP}
    DeleteRegValue HKCU "${RUNKEY}" "Movie Date"
  ${EndIf}
  ${IfNot} ${SectionIsSelected} ${MAGNET}
    ReadRegStr $R0 HKCU "Software\Movie Date" "Magnet"
    ${If} $R0 != ""
      Call dropMagnet
    ${EndIf}
  ${EndIf}
SectionEnd
!macro dropMagnet un
Function ${un}dropMagnet
  ReadRegStr $R0 HKCU "${CLASS}\magnet\shell\open\command" ""
  ReadRegStr $R1 HKCU "Software\Movie Date" "MagnetBefore"
  ${If} $R0 == '"$INSTDIR\Movie Date.exe" "%1"' ; only if it's still ours
    ${If} $R1 != ""
      WriteRegStr HKCU "${CLASS}\magnet\shell\open\command" "" "$R1"
    ${Else}
      DeleteRegKey HKCU "${CLASS}\magnet"
    ${EndIf}
  ${EndIf}
  DeleteRegKey HKCU "${CLASS}\MovieDate.magnet"
  DeleteRegKey HKCU "Software\Movie Date\Capabilities"
  DeleteRegValue HKCU "Software\RegisteredApplications" "Movie Date"
  DeleteRegValue HKCU "Software\Movie Date" "Magnet"
  DeleteRegValue HKCU "Software\Movie Date" "MagnetBefore"
FunctionEnd
!macroend
!insertmacro dropMagnet ""
!insertmacro dropMagnet "un."

Section "Uninstall"
  Call un.closeApp
  ReadRegStr $R0 HKCU "Software\Movie Date" "Magnet"
  ${If} $R0 != ""
    Call un.dropMagnet
  ${EndIf}
  Delete "$INSTDIR\app\node.exe"
  Delete "$INSTDIR\app\ffmpeg.exe"
  Delete "$INSTDIR\app\helper.cjs"
  Delete "$INSTDIR\app\index.html"
  Delete "$INSTDIR\app\WebView2Loader.dll"
  RMDir /r "$LOCALAPPDATA\Movie Date\Window"
  RMDir "$LOCALAPPDATA\Movie Date"
  RMDir "$INSTDIR\app"
  Delete "$INSTDIR\Movie Date.exe"
  Delete "$INSTDIR\README.txt"
  Delete "$INSTDIR\Uninstall.exe"
  Delete "$SMPROGRAMS\Movie Date.lnk"
  Delete "$DESKTOP\Movie Date.lnk"
  DeleteRegValue HKCU "${RUNKEY}" "Movie Date"
  DeleteRegKey HKCU "${UNKEY}"
  DeleteRegKey HKCU "Software\Movie Date"
  ${If} ${FileExists} "$INSTDIR\cashed_movies"
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Delete your saved movies too? They are in:$\r$\n$INSTDIR\cashed_movies$\r$\n$\r$\nChoose No to keep them." /SD IDNO IDNO keep
    RMDir /r "$INSTDIR\cashed_movies"
    keep:
  ${EndIf}
  RMDir "$INSTDIR"
SectionEnd
