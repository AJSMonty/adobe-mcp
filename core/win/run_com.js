// Windows Script Host (JScript) runner: hands a .jsx file to Photoshop or Illustrator
// through their COM automation servers. Run with: cscript //nologo run_com.js <ProgID> <file.jsx>
// DoJavaScriptFile is synchronous, so this returns once the script has finished.
var args = WScript.Arguments;
if (args.length < 2) {
  WScript.StdErr.WriteLine("usage: run_com.js <ProgID> <script.jsx>");
  WScript.Quit(2);
}
var progId = args(0);
var file = args(1);
var app;
try {
  app = new ActiveXObject(progId);
} catch (e) {
  WScript.StdErr.WriteLine("COM_CREATE_FAILED 0x" + (e.number >>> 0).toString(16) + " " + e.message);
  WScript.Quit(3);
}
try {
  // Arguments/ExecutionMode are left at their defaults: a JScript array is not a COM
  // SAFEARRAY, and the harness wraps user code in try/catch so the debugger never opens.
  app.DoJavaScriptFile(file);
} catch (e) {
  WScript.StdErr.WriteLine("COM_CALL_FAILED 0x" + (e.number >>> 0).toString(16) + " " + e.message);
  WScript.Quit(4);
}
