; SPDX-License-Identifier: MPL-2.0
;
; Hune's Windows installer (Inno Setup 6). Do not compile it by hand:
; hune/installer.ts passes the version (hune/version.json), the package
; folder and the output name:
;
;   deno run -A hune/installer.ts [--iscc <ISCC.exe>] [--source <Hune folder>]
;
; Per-user by default (no admin, %LOCALAPPDATA%\Programs\Hune); "for all
; users" (Program Files) when the user picks it and is an administrator.
; Hune is registered as a browser the user can choose in Settings > Default
; apps; it never makes itself the default. The profile lives in
; %APPDATA%\Hune, outside the install folder: upgrades never touch it, and
; the uninstaller keeps it unless the user asks. Details: docs/releases.md
; ("Installer").

#ifndef HuneVersion
  #error "Compile with hune/installer.ts"
#endif

; Same id in hune/chrome/modules/HuneUpdateCore.mjs (uninstall key) and
; hune/installer_test.ts. Never change it: Windows would see a new program.
#define HuneAppId "B4E19A20-D627-4B9B-AA4E-DCB279E2A1D9"
; Read by hune.exe (WinTaskbar::GenerateAppUserModelID, Software\Mozilla\
; <app name>\TaskBarIDs) and set on the Start menu shortcut, so the
; shortcut, the window and its notifications are one app for Windows.
#define HuneAumid "FlukxStudio.Hune"

[Setup]
AppId={{{#HuneAppId}}
AppName=Hune
AppVersion={#HuneVersion}
AppVerName=Hune {#HuneVersion}
AppPublisher=Flukx Studio
AppPublisherURL=https://flukxstudio.fr
AppSupportURL=https://github.com/hune-browser/hune/issues
AppUpdatesURL=https://github.com/hune-browser/hune/releases
AppCopyright=Flukx Studio. MPL 2.0.
VersionInfoVersion={#HuneFileVersion}
VersionInfoCompany=Flukx Studio
VersionInfoProductName=Hune
VersionInfoProductVersion={#HuneFileVersion}
VersionInfoProductTextVersion={#HuneVersion}
VersionInfoTextVersion={#HuneVersion}
VersionInfoDescription=Hune Setup
VersionInfoCopyright=Flukx Studio. MPL 2.0.
DefaultDirName={autopf}\Hune
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog commandline
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir={#HuneOutputDir}
OutputBaseFilename={#HuneOutputBase}
SetupIconFile={#HuneIcon}
WizardStyle=modern
WizardImageFile={#HuneWizardImage}
WizardSmallImageFile={#HuneWizardSmallImage}
UninstallDisplayIcon={app}\hune.exe
UninstallDisplayName=Hune
Compression=lzma2/ultra64
SolidCompression=yes
; 2026-12-04 (docs/light.md, "Package size"): a 256 MB dictionary (the
; package is about 400 MB, ultra64 has 64 MB) and the longest match length,
; with files sorted by extension below, measured -2.2 MB with xz on the
; same files. Setup needs about the dictionary's size in memory to unpack.
LZMADictionarySize=262144
LZMANumFastBytes=273
LZMAUseSeparateProcess=yes
ChangesAssociations=yes
CloseApplications=yes
RestartApplications=no
SetupLogging=yes

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"

[CustomMessages]
en.AppDescription=A fast, light and private web browser.
fr.AppDescription=Un navigateur web rapide, léger et privé.
en.HtmlDocument=Hune HTML Document
fr.HtmlDocument=Document HTML Hune
en.PdfDocument=Hune PDF Document
fr.PdfDocument=Document PDF Hune
en.DeleteData=Also delete your Hune data on this computer (bookmarks, history, passwords, settings)?%n%nChoose No to keep it for a later install.
fr.DeleteData=Supprimer aussi vos données Hune sur cet ordinateur (favoris, historique, mots de passe, réglages) ?%n%nChoisissez Non pour les garder pour une prochaine installation.

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "{#HuneSource}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs sortfilesbyextension

[Icons]
Name: "{autoprograms}\Hune"; Filename: "{app}\hune.exe"; AppUserModelID: "{#HuneAumid}"
Name: "{autodesktop}\Hune"; Filename: "{app}\hune.exe"; AppUserModelID: "{#HuneAumid}"; Tasks: desktopicon

[Registry]
; HKA is HKCU for a per-user install, HKLM for all users. Mirrors what
; Firefox's installer writes (browser/installer/windows/nsis/shared.nsh,
; SetStartMenuInternet and SetHandlers) under Hune's names, without what
; would choose a default for the user: no ".html" or "http" default value,
; no UserChoice. Every key or value is removed by the uninstaller.

; File and link types Hune can open.
Root: HKA; Subkey: "Software\Classes\HuneHTML"; ValueType: string; ValueName: ""; ValueData: "{cm:HtmlDocument}"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\HuneHTML"; ValueType: string; ValueName: "FriendlyTypeName"; ValueData: "{cm:HtmlDocument}"
Root: HKA; Subkey: "Software\Classes\HuneHTML\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\hune.exe,0"
Root: HKA; Subkey: "Software\Classes\HuneHTML\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\hune.exe"" -osint -url ""%1"""
Root: HKA; Subkey: "Software\Classes\HunePDF"; ValueType: string; ValueName: ""; ValueData: "{cm:PdfDocument}"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\HunePDF"; ValueType: string; ValueName: "FriendlyTypeName"; ValueData: "{cm:PdfDocument}"
Root: HKA; Subkey: "Software\Classes\HunePDF\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\hune.exe,0"
Root: HKA; Subkey: "Software\Classes\HunePDF\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\hune.exe"" -osint -url ""%1"""
Root: HKA; Subkey: "Software\Classes\HuneURL"; ValueType: string; ValueName: ""; ValueData: "Hune URL"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\HuneURL"; ValueType: string; ValueName: "FriendlyTypeName"; ValueData: "Hune URL"
Root: HKA; Subkey: "Software\Classes\HuneURL"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""
Root: HKA; Subkey: "Software\Classes\HuneURL\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\hune.exe,0"
Root: HKA; Subkey: "Software\Classes\HuneURL\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\hune.exe"" -osint -url ""%1"""

; "Open with" lists Hune for these files, without making it their default.
; A parent comes before its subkeys: the uninstaller reads this section
; backwards, and would find it not yet empty.
Root: HKA; Subkey: "Software\Classes\.htm"; Flags: uninsdeletekeyifempty
Root: HKA; Subkey: "Software\Classes\.html"; Flags: uninsdeletekeyifempty
Root: HKA; Subkey: "Software\Classes\.shtml"; Flags: uninsdeletekeyifempty
Root: HKA; Subkey: "Software\Classes\.xht"; Flags: uninsdeletekeyifempty
Root: HKA; Subkey: "Software\Classes\.xhtml"; Flags: uninsdeletekeyifempty
Root: HKA; Subkey: "Software\Classes\.pdf"; Flags: uninsdeletekeyifempty
Root: HKA; Subkey: "Software\Classes\.htm\OpenWithProgids"; ValueType: string; ValueName: "HuneHTML"; ValueData: ""; Flags: uninsdeletevalue uninsdeletekeyifempty
Root: HKA; Subkey: "Software\Classes\.html\OpenWithProgids"; ValueType: string; ValueName: "HuneHTML"; ValueData: ""; Flags: uninsdeletevalue uninsdeletekeyifempty
Root: HKA; Subkey: "Software\Classes\.shtml\OpenWithProgids"; ValueType: string; ValueName: "HuneHTML"; ValueData: ""; Flags: uninsdeletevalue uninsdeletekeyifempty
Root: HKA; Subkey: "Software\Classes\.xht\OpenWithProgids"; ValueType: string; ValueName: "HuneHTML"; ValueData: ""; Flags: uninsdeletevalue uninsdeletekeyifempty
Root: HKA; Subkey: "Software\Classes\.xhtml\OpenWithProgids"; ValueType: string; ValueName: "HuneHTML"; ValueData: ""; Flags: uninsdeletevalue uninsdeletekeyifempty
Root: HKA; Subkey: "Software\Classes\.pdf\OpenWithProgids"; ValueType: string; ValueName: "HunePDF"; ValueData: ""; Flags: uninsdeletevalue uninsdeletekeyifempty

; The command Windows uses when the user picks Hune in "Open with".
; Parents a clean Windows may not have: removed again if left empty.
Root: HKA; Subkey: "Software\Classes\Applications"; Flags: uninsdeletekeyifempty
Root: HKA; Subkey: "Software\Classes\Applications\hune.exe"; ValueType: string; ValueName: "FriendlyAppName"; ValueData: "Hune"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\Applications\hune.exe\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\hune.exe,0"
Root: HKA; Subkey: "Software\Classes\Applications\hune.exe\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\hune.exe"" -osint -url ""%1"""
Root: HKA; Subkey: "Software\Classes\Applications\hune.exe\SupportedTypes"; ValueType: string; ValueName: ".htm"; ValueData: ""
Root: HKA; Subkey: "Software\Classes\Applications\hune.exe\SupportedTypes"; ValueType: string; ValueName: ".html"; ValueData: ""
Root: HKA; Subkey: "Software\Classes\Applications\hune.exe\SupportedTypes"; ValueType: string; ValueName: ".shtml"; ValueData: ""
Root: HKA; Subkey: "Software\Classes\Applications\hune.exe\SupportedTypes"; ValueType: string; ValueName: ".xht"; ValueData: ""
Root: HKA; Subkey: "Software\Classes\Applications\hune.exe\SupportedTypes"; ValueType: string; ValueName: ".xhtml"; ValueData: ""
Root: HKA; Subkey: "Software\Classes\Applications\hune.exe\SupportedTypes"; ValueType: string; ValueName: ".pdf"; ValueData: ""

; Hune as a browser in Settings > Default apps (RegisteredApplications
; points at Capabilities). The name "Hune" is what the welcome and
; settings pages open (HuneDefaultBrowser.sys.mjs).
Root: HKA; Subkey: "Software\Clients"; Flags: uninsdeletekeyifempty
Root: HKA; Subkey: "Software\Clients\StartMenuInternet"; Flags: uninsdeletekeyifempty
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Hune"; ValueType: string; ValueName: ""; ValueData: "Hune"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Hune\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\hune.exe,0"
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Hune\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\hune.exe"""
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Hune\Capabilities"; ValueType: string; ValueName: "ApplicationName"; ValueData: "Hune"
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Hune\Capabilities"; ValueType: string; ValueName: "ApplicationDescription"; ValueData: "{cm:AppDescription}"
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Hune\Capabilities"; ValueType: string; ValueName: "ApplicationIcon"; ValueData: "{app}\hune.exe,0"
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Hune\Capabilities\FileAssociations"; ValueType: string; ValueName: ".htm"; ValueData: "HuneHTML"
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Hune\Capabilities\FileAssociations"; ValueType: string; ValueName: ".html"; ValueData: "HuneHTML"
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Hune\Capabilities\FileAssociations"; ValueType: string; ValueName: ".shtml"; ValueData: "HuneHTML"
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Hune\Capabilities\FileAssociations"; ValueType: string; ValueName: ".xht"; ValueData: "HuneHTML"
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Hune\Capabilities\FileAssociations"; ValueType: string; ValueName: ".xhtml"; ValueData: "HuneHTML"
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Hune\Capabilities\FileAssociations"; ValueType: string; ValueName: ".pdf"; ValueData: "HunePDF"
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Hune\Capabilities\URLAssociations"; ValueType: string; ValueName: "http"; ValueData: "HuneURL"
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Hune\Capabilities\URLAssociations"; ValueType: string; ValueName: "https"; ValueData: "HuneURL"
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Hune\Capabilities\StartMenu"; ValueType: string; ValueName: "StartMenuInternet"; ValueData: "Hune"
Root: HKA; Subkey: "Software\RegisteredApplications"; ValueType: string; ValueName: "Hune"; ValueData: "Software\Clients\StartMenuInternet\Hune\Capabilities"; Flags: uninsdeletevalue

; Taskbar id of this install (see HuneAumid above). A parent comes
; before its subkeys: the uninstaller reads this section backwards.
Root: HKA; Subkey: "Software\Mozilla\Hune"; Flags: uninsdeletekeyifempty
Root: HKA; Subkey: "Software\Mozilla\Hune\TaskBarIDs"; ValueType: string; ValueName: "{app}"; ValueData: "{#HuneAumid}"; Flags: uninsdeletevalue uninsdeletekeyifempty

[Run]
Filename: "{app}\hune.exe"; Description: "{cm:LaunchProgram,Hune}"; Flags: nowait postinstall skipifsilent runasoriginaluser

[Code]
var
  DeleteUserData: Boolean;
  AppIsHune: Boolean;

{ True when the folder is Hune's: it holds hune.exe and is named Hune
  (Inno adds "\Hune" to any folder the user browses to). Nothing else is
  ever emptied, whatever folder was picked. }
function IsHuneFolder(Dir: String): Boolean;
begin
  Result := (CompareText(ExtractFileName(RemoveBackslashUnlessRoot(Dir)), 'Hune') = 0)
    and FileExists(AddBackslash(Dir) + 'hune.exe');
end;

{ unins000.exe, unins000.dat, unins000.msg: the uninstaller's own files. }
function IsUninstallerFile(Name: String): Boolean;
begin
  Result := (Length(Name) = 12) and (CompareText(Copy(Name, 1, 5), 'unins') = 0);
end;

{ The optional pack files a light package left out (hune-packs.txt,
  passed by hune/installer.ts as "sha256:name;..."; empty for a full
  package): takes the next one off Rest. False when none is left. }
function NextPack(var Rest: String; var Sha: String; var Name: String): Boolean;
var
  Item: String;
  P: Integer;
begin
  Result := False;
  while (Rest <> '') and not Result do
  begin
    P := Pos(';', Rest);
    if P = 0 then
    begin
      Item := Rest;
      Rest := '';
    end else
    begin
      Item := Copy(Rest, 1, P - 1);
      Delete(Rest, 1, P);
    end;
    P := Pos(':', Item);
    if P > 0 then
    begin
      Sha := Copy(Item, 1, P - 1);
      Name := Copy(Item, P + 1, Length(Item));
      Result := True;
    end;
  end;
end;

{ Whether Dir holds the file Name with this SHA-256. }
function HasFile(Dir: String; Name: String; Sha: String): Boolean;
var
  Have: String;
begin
  try
    Have := GetSHA256OfFile(AddBackslash(Dir) + Name);
  except
    Have := '';
  end;
  Result := CompareText(Have, Sha) = 0;
end;

{ True for an optional pack file of this build that Dir already has with
  the build's SHA-256: an upgrade keeps it, so it is not fetched again. A
  file of another build is not kept. }
function IsKeptPack(Dir: String; Name: String): Boolean;
var
  Rest, Sha, PackName: String;
begin
  Result := False;
  Rest := '{#HunePacks}';
  while NextPack(Rest, Sha, PackName) do
    if CompareText(PackName, Name) = 0 then
    begin
      Result := HasFile(Dir, Name, Sha);
      Exit;
    end;
end;

{ The address of the packs: hune.packs.baseUrl of the build (passed by
  hune/installer.ts), or /PACKSURL= on the command line (tests). https,
  or http on this computer, as in the browser (HunePacksCore.mjs). }
function PacksUrl(): String;
begin
  Result := ExpandConstant('{param:PACKSURL|{#HunePacksUrl}}');
  if (Result <> '') and (Result[Length(Result)] <> '/') then
    Result := Result + '/';
  if not ((Copy(Result, 1, 8) = 'https://')
    or (Copy(Result, 1, 17) = 'http://127.0.0.1:')
    or (Copy(Result, 1, 17) = 'http://localhost:')) then
    Result := '';
end;

{ An install for all users (Program Files): Hune cannot write its own
  folder, so the setup fetches the optional packs of a light package
  itself, from the same files as the browser (<url><sha256><extension>),
  checked against the build's SHA-256 by DownloadTemporaryFile before they
  are copied in. A pack that cannot be fetched is written in the setup log
  and left out: the install goes on, WebGPU or local AI stay off until the
  next upgrade fetches it. A per-user install leaves this to Hune at its
  first start (HunePacks.sys.mjs). }
procedure InstallPacks(Dir: String);
var
  Rest, Sha, Name, Url, Temp: String;
begin
  Rest := '{#HunePacks}';
  if Rest = '' then
    Exit;
  Url := PacksUrl();
  if Url = '' then
  begin
    Log('Hune packs: no https address, none fetched');
    Exit;
  end;
  while NextPack(Rest, Sha, Name) do
  begin
    if HasFile(Dir, Name, Sha) then
    begin
      Log('Hune pack already there: ' + Name);
      Continue;
    end;
    try
      DownloadTemporaryFile(Url + Sha + ExtractFileExt(Name), Sha + ExtractFileExt(Name), Sha, nil);
      Temp := ExpandConstant('{tmp}\') + Sha + ExtractFileExt(Name);
      { FileCopy is not atomic: the copy is checked again, and a file
        that is not the build's never stays in the folder. }
      if FileCopy(Temp, AddBackslash(Dir) + Name, False)
        and HasFile(Dir, Name, Sha) then
        Log('Hune pack installed: ' + Name)
      else
      begin
        DeleteFile(AddBackslash(Dir) + Name);
        Log('Hune pack not installed, copy failed: ' + Name);
      end;
      DeleteFile(Temp);
    except
      Log('Hune pack not installed: ' + Name + ': ' + GetExceptionMessage);
    end;
  end;
end;

{ Empties Hune's folder except the uninstaller (unins000.*) and the
  optional pack files of this build (IsKeptPack), so an upgrade leaves no
  file of the previous version behind. }
procedure ClearFolder(Dir: String);
var
  Find: TFindRec;
  Path: String;
begin
  if not IsHuneFolder(Dir) then
    Exit;
  if FindFirst(AddBackslash(Dir) + '*', Find) then
  try
    repeat
      if (Find.Name <> '.') and (Find.Name <> '..')
        and not IsUninstallerFile(Find.Name)
        and not ((Find.Attributes and FILE_ATTRIBUTE_DIRECTORY = 0)
          and IsKeptPack(Dir, Find.Name)) then
      begin
        Path := AddBackslash(Dir) + Find.Name;
        if Find.Attributes and FILE_ATTRIBUTE_DIRECTORY <> 0 then
          DelTree(Path, True, True, True)
        else
          DeleteFile(Path);
      end;
    until not FindNext(Find);
  finally
    FindClose(Find);
  end;
end;

{ Where a Start menu shortcut points, empty when it cannot be read. }
function ShortcutTarget(Path: String): String;
var
  Shell, Link: Variant;
begin
  Result := '';
  try
    Shell := CreateOleObject('WScript.Shell');
    Link := Shell.CreateShortcut(Path);
    Result := Link.TargetPath;
  except
    Result := '';
  end;
end;

{ B8: the private browsing shortcut the browser made by itself at its
  first start (Firefox's StartupOSIntegration, "Hune Private Browsing" in
  the user's language, with the runtime's mask icon), from this folder or
  from another Hune folder. Firefox's own shortcut is left alone. }
procedure RemovePrivateShortcuts(App: String);
var
  Find: TFindRec;
  Dir, Path, Target: String;
begin
  Dir := ExpandConstant('{userprograms}');
  if FindFirst(AddBackslash(Dir) + '*.lnk', Find) then
  try
    repeat
      Path := AddBackslash(Dir) + Find.Name;
      Target := Lowercase(ShortcutTarget(Path));
      if (Target = Lowercase(AddBackslash(App) + 'private_browsing.exe'))
        or ((ExtractFileName(Target) = 'private_browsing.exe')
          and (Pos('hune', Lowercase(Find.Name)) > 0)) then
        DeleteFile(Path);
    until not FindNext(Find);
  finally
    FindClose(Find);
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssInstall then
    ClearFolder(ExpandConstant('{app}'));
  if (CurStep = ssPostInstall) and IsAdminInstallMode then
    InstallPacks(ExpandConstant('{app}'));
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  App: String;
begin
  App := ExpandConstant('{app}');
  if CurUninstallStep = usUninstall then
  begin
    { Checked before the uninstaller deletes the logged files, hune.exe
      among them: afterwards the folder no longer looks like Hune's. }
    AppIsHune := IsHuneFolder(App);
    DeleteUserData := (not UninstallSilent) and
      (MsgBox(CustomMessage('DeleteData'), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES);
  end;
  if CurUninstallStep = usPostUninstall then
  begin
    RemovePrivateShortcuts(App);
    { Files an automatic update added are not in the uninstall log. }
    if AppIsHune then
    begin
      DelTree(App, True, True, True);
      DelTree(App + '.old', True, True, True);
      DelTree(App + '.update', True, True, True);
    end;
    if DeleteUserData then
    begin
      DelTree(ExpandConstant('{userappdata}\Hune'), True, True, True);
      DelTree(ExpandConstant('{localappdata}\Hune'), True, True, True);
    end;
  end;
end;
