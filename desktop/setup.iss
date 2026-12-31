[Setup]
AppId=VideoPublishWorkbench
AppName=发布工作台
AppVersion=1.0.0
DefaultDirName={localappdata}\Programs\VideoPublishWorkbench
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
AppMutex=Local\VideoPublishWorkbench.Running
SetupIconFile=..\.panel\launcher.ico
UninstallDisplayIcon={app}\Workbench.exe
OutputDir=..\dist
OutputBaseFilename=发布工作台-安装包-x64
WizardStyle=modern
Compression=lzma2/fast
SolidCompression=yes
CloseApplications=no

[Languages]
Name: "zh"; MessagesFile: "..\.build\zh.isl"

[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs

[Dirs]
Name: "{app}\媒体工作台\runtime\models"

[Icons]
Name: "{userdesktop}\发布工作台"; Filename: "{app}\Workbench.exe"; WorkingDir: "{app}"
Name: "{userprograms}\发布工作台"; Filename: "{app}\Workbench.exe"; WorkingDir: "{app}"

[Run]
Filename: "{app}\Workbench.exe"; Description: "立即打开发布工作台"; Flags: nowait postinstall skipifsilent

[Code]
var
  Names: TInputQueryWizardPage;

procedure InitializeWizard;
begin
  Names := CreateInputQueryPage(wpWelcome, '设置抖音账号', '填写平台显示的昵称，无需输入密码。',
    '仅使用一个账号时请留空第二项。全部留空可使用示例账号体验界面。视频号可在工作台内添加。');
  Names.Add('抖音昵称（选填）', False);
  Names.Add('第二个抖音昵称（选填）', False);
end;

function HasPool: Boolean;
begin
  Result := FileExists(ExpandConstant('{app}\发布管理.md')) or
    FileExists(ExpandConstant('{app}\.panel\douyin-accounts.local.json'));
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := (PageID = Names.ID) and HasPool;
end;

function ValidName(Value: String): Boolean;
begin
  Result := (Length(Value) <= 64) and (Pos('|', Value) = 0) and
    (Pos('"', Value) = 0) and (Pos('\', Value) = 0) and (Pos(#9, Value) = 0);
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var A, B: String;
begin
  Result := True;
  if CurPageID <> Names.ID then Exit;
  A := Trim(Names.Values[0]);
  B := Trim(Names.Values[1]);
  Result := ValidName(A) and ValidName(B) and ((B = '') or ((A <> '') and (A <> B)));
  if not Result then
    MsgBox('请从第一项开始填写不同的昵称，每项最多 64 个字符，不能含双引号、反斜杠或竖线。', mbError, MB_OK);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var A, B: String; Lines: TArrayOfString;
begin
  if (CurStep <> ssPostInstall) or HasPool then Exit;
  A := Trim(Names.Values[0]);
  B := Trim(Names.Values[1]);
  if A = '' then Exit;
  SetArrayLength(Lines, 1);
  Lines[0] := '{"dy1":"抖音 ' + A + '"';
  if B <> '' then Lines[0] := Lines[0] + ',"dy2":"抖音 ' + B + '"';
  Lines[0] := Lines[0] + '}';
  if not SaveStringsToUTF8File(ExpandConstant('{app}\.panel\douyin-accounts.local.json'), Lines, False) then
    RaiseException('无法保存账号配置，请检查安装目录的写入权限。');
end;
