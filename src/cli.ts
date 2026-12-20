#!/usr/bin/env node
import {installedDurableVersion} from './maintenance-migration.js';
import type {McpConnectionConfig} from '@bob-local/interactive';
import { Command } from "commander";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { Server as HttpsServer } from "node:https";
import { State } from "./state.js";
const configPath = join(homedir(), ".config/bob/cli.json");
const localConfig: { state?: string; endpoint?: string; terminalHost?:string } = existsSync(configPath)
  ? JSON.parse(readFileSync(configPath, "utf8")) : {};
const cli = new Command()
  .name("bob")
  .description("Bob — run AI agents on your Linux machine from your Android phone.\nRun `bob` in a terminal for the interactive menu, or `bob setup` to get started.")
  .option(
    "--state <directory>",
    "Isolated state directory",
    localConfig.state ?? join(homedir(), ".local/share/bob")
  )
  .addHelpText('after', '\nRun `bob advanced` to see power-user and plumbing commands.');
cli.action(async()=>{
 if(!process.stdin.isTTY||!process.stdout.isTTY){cli.outputHelp();return;}
 const {menuOnTerminal}=await import('./cli-menu.js');await menuOnTerminal(resolve(cli.opts().state));
});
cli.command('menu',{hidden:true}).description('Open the interactive dashboard and guided setup submenus').action(async()=>{
 const {menuOnTerminal}=await import('./cli-menu.js');await menuOnTerminal(resolve(cli.opts().state));
});
const state = () => new State(resolve(cli.opts().state));
const unitName = (s: State) => `bob-${s.id}.service`;
function systemctl(s: State, verb: string) {
  const r = spawnSync("systemctl", ["--user", verb, unitName(s)], {
    stdio: "inherit",
  });
  if (r.status !== 0) throw new Error(`systemctl ${verb} failed`);
}
cli
  .command("setup")
  .description("Guided 3-step setup (AI provider, Tailscale, QR pairing)")
  .option("--cwd <path>", "Initialize offline with this working folder (non-interactive)")
  .option("--guided", "Run the interactive guided setup wizard", false)
  .action(async (o) => {
    const runGuided=o.guided||(!o.cwd&&process.stdin.isTTY&&process.stdout.isTTY);
    if(runGuided){const {setupOnTerminal}=await import('./setup-host.js');await setupOnTerminal(resolve(cli.opts().state));return;}
    const cwd=resolve(o.cwd??process.cwd());
    if(!existsSync(cwd)||!statSync(cwd).isDirectory())throw Error('Working directory must be an existing directory');
    const s = state();
    s.set("cwd", cwd);
    console.log(
      JSON.stringify({
        backendId: s.id,
        state: s.dir,
        node: process.version,
        durable: installedDurableVersion(),
        provider: "not configured",
      })
    );
    s.close();
  });
const updates=cli.command('updates',{hidden:true}).description('Install the supervised backend update service; Android signing is optional and separate');
updates.command('install')
 .description('Install updates for an offline backend, or explicitly hand over its standalone user service from an independent maintenance process')
 .requiredOption('--source <directory>','Bob source checkout used for future builds')
 .requiredOption('--origin <url>','Local backend health origin, preserving existing TLS/proxy arrangement')
 .option('--endpoint <url>','Trusted reachable backend origin for readiness verification')
 .option('--host <ip>','Preserved loopback or Tailscale listener','127.0.0.1')
 .option('--port <port>','Preserved backend listener port','49158')
 .option('--home <directory>','Backend-scoped supervisor installation home')
 .option('--current-cli <file>','Compiled runtime to package (defaults to source/dist/cli.js)')
 .option('--cert <file>','Preserved TLS certificate file')
 .option('--key <file>','Preserved TLS private-key file')
 .option('--java-home <directory>','Existing Java installation for Android builds')
 .option('--android-home <directory>','Existing licensed Android SDK')
 .option('--signing-properties <file>','Existing private Android signing properties; never regenerated')
 .option('--reference-apk <file>','Trusted installed-app signing reference APK')
 .option('--expected-dropins-sha256 <digest>','Explicit digest approving the exact preserved service drop-ins')
 .option('--retained-journal-home <directory>','Existing valid migration evidence, if required by this state')
 .option('--replace-standalone','Explicitly stop and replace this backend’s standalone user service',false)
 .option('--expected-unit-sha256 <digest>','Required exact original service-file SHA-256 for replacement')
 .action(async o=>{
  const {installUpdatesOnHost}=await import('./maintenance-setup.js');
  const result=await installUpdatesOnHost({...o,stateDir:resolve(cli.opts().state),port:Number(o.port)});
  console.log(JSON.stringify(result));
  console.log(result.androidConfigured?'Supervised backend is ready. Android builds retain signing verification; installation still requires your approval.':'Supervised backend is ready. Android builds need Java, the Android SDK, existing signing properties and a trusted reference APK; no signing key was generated.');
 });
cli
  .command("provider",{hidden:true})
  .requiredOption("--model <id>")
  .option("--provider <name>","openai or anthropic","openai")
  .description("Configure provider; read key from stdin, never argv")
  .action(async (o) => {
    let key = "";
    for await (const c of process.stdin) {
      key += c;
      if (key.length > 10000) throw new Error("Credential too long");
    }
    key = key.trim();
    if (!key) throw new Error("No credential supplied on stdin");
    if(!["openai","anthropic"].includes(o.provider))throw Error("Unsupported provider");
    const {createBackendModels}=await import('./backend-models.js');
    const {setProviderKey}=await import('./provider-auth.js');
    const s = state();
    try{
      if(!createBackendModels(s).getModel(o.provider,o.model))throw Error('Unknown model');
      await setProviderKey(s,o.provider,key);
      s.set("model", { provider: o.provider, modelId: o.model });
    }finally{s.close();}
    console.log("Backend credential stored; live inference not yet verified.");
  });
cli
  .command("serve",{hidden:true})
  .option("--host <host>", "Loopback or Tailscale IP", "127.0.0.1")
  .option("--terminal-host <ip>", "Separate local Tailscale IPv4 for Mosh behind an HTTPS proxy")
  .option("--port <port>", "Port", "49158")
  .option("--cert <file>")
  .option("--key <file>")
  .action(async (o) => {
    if ((o.cert !== undefined) !== (o.key !== undefined))
      throw new Error("--cert and --key must be supplied together");
    const {serve}=await import('./server.js');
    const s = state();
    const app = await serve(s, {
      host: o.host,
      terminalHost:o.terminalHost??(localConfig.state&&resolve(localConfig.state)===s.dir?localConfig.terminalHost:undefined),
      port: Number(o.port),
      tls: o.cert !== undefined ? { cert: o.cert, key: o.key } : undefined,
    });
    console.log(
      JSON.stringify({
        backendId: s.id,
        listening: app.server.address(),
        encrypted: app.server instanceof HttpsServer,
      })
    );
    let closing = false;
    const close = async () => {
      if (closing) return;
      closing = true;
      await app.close();
      s.close();
    };
    process.on("SIGTERM", () => void close());
    process.on("SIGINT", () => void close());
  });
// Discovery reuses setup inspection and never initializes or starts a runtime.
async function localBackend(directory: string) {
  const {inspectSetup} = await import('./setup-host.js');
  const local = inspectSetup(directory);
  if (!local.exists || !local.owned || !local.backendId || !local.endpoint)
    throw new Error('No running local Bob backend with a saved HTTPS endpoint was found.');
  const {verifySetupEndpoint} = await import('./setup-service.js');
  await verifySetupEndpoint(local.endpoint, local.backendId);
  return {backendId: local.backendId, endpoint: local.endpoint, state: directory};
}
cli.command('discover',{hidden:true})
  .description('Find and verify this user’s existing local Bob backend; does not start a runtime')
  .action(async () => {
    console.log(JSON.stringify(await localBackend(resolve(cli.opts().state))));
  });
cli
  .command("pair")
  .alias("connect")
  .description("Show a QR code to pair your Android phone")
  .option("--json", "Output only the invitation JSON", false)
  .option("--local", "Use and verify the existing running local backend", false)
  .option("--endpoint <url>")
  .option(
    "--dev-loopback",
    "Allow loopback HTTP for isolated development only",
    false
  )
  .action(async (o) => {
    const selectedState = resolve(cli.opts().state);
    const local = o.local ? await localBackend(selectedState) : undefined;
    const endpoint = o.endpoint ?? local?.endpoint ?? (localConfig.state && resolve(localConfig.state) === selectedState ? localConfig.endpoint : undefined);
    if (!endpoint) throw new Error("No connection address saved. Run bob connect --endpoint <your Tailscale HTTPS address> once.");
    const u = new URL(endpoint);
    if (u.username || u.password || u.pathname !== "/" || u.search || u.hash)
      throw new Error("Endpoint must be an origin");
    if (
      u.protocol !== "https:" &&
      !(
        o.devLoopback &&
        u.protocol === "http:" &&
        ["127.0.0.1", "localhost"].includes(u.hostname)
      )
    )
      throw new Error("HTTPS required");
    if (!o.devLoopback && !u.hostname.endsWith(".ts.net"))
      throw new Error("Remote endpoint must be a Tailscale HTTPS name");
    const s = state(),
      i = s.invite();
    const payload = {
      protocol: 1,
      backendId: s.id,
      endpoint: u.origin,
      invitation: i.token,
      expiresAt: i.expiresAt,
    };
    try {
      const json = JSON.stringify(payload);
      if (o.json) console.log(json);
      else {
        const {default:QRCode} = await import('qrcode');
        console.log(await QRCode.toString(json, {type: "terminal", small: true}));
        console.log("Scan the QR code in Bob on your phone, or paste this JSON into Bob Desktop:");
        console.log(json);
        console.log("This invitation is private, single-use and expires shortly.");
      }
    } finally { s.close(); }
    if (o.endpoint) {
      mkdirSync(join(homedir(), ".config/bob"), { recursive: true, mode: 0o700 });
      writeFileSync(configPath, JSON.stringify({ state: selectedState, endpoint: u.origin,...(localConfig.state&&resolve(localConfig.state)===selectedState&&localConfig.terminalHost?{terminalHost:localConfig.terminalHost}:{}) }, null, 2) + "\n", { mode: 0o600 });
    }
  });
cli.command("list",{hidden:true}).description("List paired devices").action(() => {
  const s = state();
  console.log(JSON.stringify(s.devices(), null, 2));
  s.close();
});
cli.command("revoke <device>",{hidden:true}).description("Revoke a paired device").action((id) => {
  const s = state();
  s.revoke(id);
  console.log(
    JSON.stringify(
      s.devices().find((d) => d.id === id) ?? { error: "not found" }
    )
  );
  s.close();
});
cli
  .command("service-install",{hidden:true})
  .description("Write the systemd user service unit file")
  .option("--host <host>", "Bind address", "127.0.0.1")
  .option("--port <port>", "Port", "49158")
  .action((o) => {
    const s = state();
    const dir = join(homedir(), ".config/systemd/user");
    mkdirSync(dir, { recursive: true });
    const quote = (x: string) =>
      '"' +
      x.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%") +
      '"';
    const unit = `[Unit]\nDescription=Bob isolated Durable backend ${
      s.id
    }\nAfter=network.target\n\n[Service]\nType=simple\nUMask=0077\nExecStart=${[
      process.execPath,
      resolve(process.argv[1]),
      "--state",
      s.dir,
      "serve",
      "--host",
      o.host,
      "--port",
      o.port,
    ]
      .map(quote)
      .join(
        " "
      )}\nRestart=on-failure\nRestartSec=5\n\n[Install]\nWantedBy=default.target\n`;
    const path = join(dir, unitName(s));
    writeFileSync(path, unit, { mode: 0o600 });
    const r = spawnSync("systemctl", ["--user", "daemon-reload"], {
      stdio: "inherit",
    });
    if (r.status !== 0) throw new Error("daemon-reload failed");
    console.log(path);
    console.log(
      "Not enabled automatically. Boot before login needs explicit loginctl enable-linger approval."
    );
    s.close();
  });
for (const [verb,desc] of [["start","Start Bob in the background"],["stop","Stop Bob"],["restart","Restart Bob"],["status","Show Bob service status"]] as const)
  cli.command(verb).description(desc).action(() => {
    const s = state();
    try {
      systemctl(s, verb);
    } finally {
      s.close();
    }
  });
cli.command('login').description('Sign in with your OpenAI ChatGPT subscription').option('--provider <id>','Supported subscription provider','openai').requiredOption('--model <id>').action(async o=>{
 const {createBackendModels}=await import('./backend-models.js');
 const s=state();
 try{
  if(o.provider!=='openai')throw Error('Only the supported OpenAI ChatGPT login is enabled');
  const models=createBackendModels(s);if(!models.getModel(o.provider,o.model))throw Error('Unknown model');
  const signal=AbortSignal.timeout(300000);
  try{await models.login(o.provider,'oauth',{
   signal,
   notify:event=>{if(event.type==='auth_url')console.log('Open this URL in your browser on this laptop:\n'+event.url+'\nComplete the browser callback; do not paste credentials into chat.');},
   prompt:prompt=>new Promise((_,reject)=>{const abort=prompt.signal??signal;if(abort.aborted)reject(Error('Login cancelled'));else abort.addEventListener('abort',()=>reject(Error('Login cancelled')),{once:true});}),
  },{getDeviceId:()=>s.id,agentName:'Bob'});}catch{throw Error('Bob ChatGPT login did not complete. Retry on this laptop with port 1455 available; no unrelated credentials were imported.');}
  s.set('model',{provider:o.provider,modelId:o.model});
  console.log('Bob subscription login stored in this backend only; live inference not yet verified.');
 }finally{s.close();}
});
cli.command("doctor")
 .description('Check Bob health and local configuration (read-only)')
 .option('--check','Exit 1 for configuration errors (warnings alone exit 0)',false)
 .action(async o=>{
  const {diagnose}=await import('./doctor.js');
  const report=diagnose(resolve(cli.opts().state));
  console.log(JSON.stringify(report,null,2));
  if(o.check&&report.status==='error')process.exitCode=1;
 });
cli.command('runtimes')
 .description('Show available chat runtimes (Pi Durable, OMP, AGY) and local Hindsight memory')
 .option('--json','Output runtime status as JSON',false)
 .option('--no-probe','Skip local Hindsight server reachability check')
 .action(async o=>{
  const {inspectLocalRuntimes,formatRuntimeSummary,probeHindsightReachable,DEFAULT_HINDSIGHT_URL}=await import('./cli-extras.js');
  const dir=resolve(cli.opts().state);
  const summary=inspectLocalRuntimes(dir);
  const live=o.probe&&summary.hindsight.enabled?await probeHindsightReachable(summary.hindsight.baseUrl??DEFAULT_HINDSIGHT_URL):undefined;
  if(o.json){console.log(JSON.stringify({...summary,...(live?{hindsightLive:live}:{})},null,2));return;}
  console.log(formatRuntimeSummary(summary,live));
 });
const extras=cli.command('extras')
 .description('Get optional extras (Android APK, OMP/AGY ACP runtimes, local Hindsight, Mosh, browser, modules)')
 .option('--list','List extras and their status without prompting',false)
 .option('--json','Output extras status as JSON',false)
 .action(async o=>{
  const {extrasOnTerminal,inspectExtras,formatExtrasList}=await import('./cli-extras.js');
  const dir=resolve(cli.opts().state);
  if(o.json){console.log(JSON.stringify(inspectExtras(dir),null,2));return;}
  if(o.list){console.log(formatExtrasList(inspectExtras(dir)));return;}
  await extrasOnTerminal(dir);
 });
extras.command('install <name>')
 .description('Install or configure an extra (apk, omp, agy, hindsight, tailscale, mosh, browser, or a module)')
 .option('--download','For apk: also download the APK file locally',false)
 .option('--output <path>','For apk --download: destination file path')
 .option('--url <url>','For hindsight: Hindsight server URL (default http://127.0.0.1:8888)')
 .option('-y, --yes','Skip confirmation prompt',false)
 .action(async (name,o)=>{
  const {installExtra}=await import('./cli-extras.js');
  await installExtra(name,resolve(cli.opts().state),o);
 });
cli.command('advanced')
 .description('List power-user and low-level plumbing commands')
 .action(()=>{
  console.log([
   'Advanced / power-user commands (run `bob <command> --help` for details):',
   '',
   '  menu              Interactive terminal dashboard',
   '  provider          Configure API key provider from stdin',
   '  serve             Run the Bob HTTP/HTTPS server in the foreground',
   '  discover          Find and verify an existing local Bob backend',
   '  service-install   Write the systemd user service unit file',
   '  list / revoke     List or revoke paired devices',
   '  updates           Install supervised auto-update service',
   '  update            Offline verified tarball release upgrade',
   '  backup / restore  Back up or restore Bob state',
   '  export / migrate  Export full backup or run schema migration',
   '  mcp               Manage MCP server connections & OAuth',
   '  module            Manage Bob runtime modules',
   '  peer              Manage backend-to-backend peer links',
   '  delegation        Configure subagent routing, profiles & bounds',
  ].join('\n'));
 });
cli.command("backup <destination>",{hidden:true}).description("Back up Bob state").action(async (path) => {
  const {backupState}=await import("./recovery.js");
  const s = state();
  try {
    console.log(JSON.stringify(await backupState(s, resolve(path)), null, 2));
  } finally {
    s.close();
  }
});
cli.command("restore <source> <destination>",{hidden:true}).description("Restore Bob state from backup").action(async (source, destination) => {
  const {restoreState}=await import("./recovery.js");
  console.log(
    JSON.stringify(restoreState(resolve(source), resolve(destination)), null, 2)
  );
});
cli
  .command("export <destination>",{hidden:true})
  .description("Full sensitive backup export; see explicit manifest coverage")
  .action(async (path) => {
    const {backupState}=await import("./recovery.js");
    const s = state();
    try {
      console.log(JSON.stringify(await backupState(s, resolve(path)), null, 2));
    } finally {
      s.close();
    }
  });
cli
  .command("update",{hidden:true})
  .requiredOption("--version <exact>")
  .requiredOption('--package <archive>','Locally supplied release archive; never downloaded')
  .requiredOption('--sha256 <hash>','Trusted exact archive checksum')
  .requiredOption('--installation <directory>','New side-by-side installation')
  .requiredOption('--destination <directory>','New migrated state; original retained')
  .requiredOption('--backup <directory>','New verified rollback backup')
  .option('--trust-release-code','Explicitly trust the release code',false)
  .action(async (o) => {
    const {updateRelease}=await import('./update.js');
    const s=state();try{console.log(JSON.stringify(await updateRelease(s,o),null,2));}finally{s.close();}
  });
cli.command('migrate',{hidden:true}).description('Explicit control-schema migration; requires settled state and verified backup')
  .requiredOption('--backup <directory>').action(async o=>{const {migrateState}=await import('./update.js');const s=state();try{console.log(JSON.stringify(await migrateState(s,resolve(o.backup))));}finally{s.close();}});
const mcp=cli.command('mcp',{hidden:true}).description('Explicit MCP connections; credentials stay on this backend');
mcp.command('list').action(async()=>{
  const {hasMcpCredential,mcpAuthType}=await import('./mcp-oauth.js');
  const s=state();try{console.log(JSON.stringify((s.get<McpConnectionConfig[]>('mcpConnections')??[]).map(c=>({...c,credentialPresent:hasMcpCredential(s,c.id,c.endpoint),authType:mcpAuthType(s,c.id,c.endpoint)})),null,2));}finally{s.close();}
});
mcp.command('configure <id>').requiredOption('--endpoint <url>').requiredOption('--tools <comma-separated>').option('--disabled','Install configuration without enabling',false).action(async(id,o)=>{
  const {McpConnection,validateMcpEndpoint}=await import('@bob-local/interactive');
  const {clearMcpCredentials}=await import('./mcp-oauth.js');
  const connection=McpConnection.parse({id,endpoint:o.endpoint,allowedTools:o.tools.split(',').map((x:string)=>x.trim()).filter(Boolean),enabled:!o.disabled});validateMcpEndpoint(connection.endpoint);
  const s=state();try{const entries=s.get<McpConnectionConfig[]>('mcpConnections')??[];if(entries.some(c=>c.id===id&&c.endpoint!==connection.endpoint))clearMcpCredentials(s,id);s.set('mcpConnections',[...entries.filter(c=>c.id!==id),connection]);console.log(JSON.stringify(connection));}finally{s.close();}
});
mcp.command('key <id>').description('Set MCP bearer credential from stdin; never argv').action(async id=>{
  const {McpConnection}=await import('@bob-local/core/contracts');
  const {mcpOAuthKey}=await import('./mcp-oauth.js');
  McpConnection.shape.id.parse(id);let key='';for await(const chunk of process.stdin){key+=chunk;if(key.length>10000)throw Error('Credential too long');}key=key.trim();if(!key)throw Error('No credential on stdin');
  const s=state();try{if(!(s.get<McpConnectionConfig[]>('mcpConnections')??[]).some(c=>c.id===id))throw Error('Configure this connection first');s.delete(mcpOAuthKey(id));s.set(`mcpKey:${id}`,key);console.log('MCP credential stored on backend.');}finally{s.close();}
});
mcp.command('auth <id>').description('Authorize an MCP connection via browser OAuth 2.0 + PKCE').option('--scope <scopes>','Optional OAuth scopes').option('--timeout <seconds>','Browser approval timeout in seconds','300').option('--no-open','Print the authorization URL without opening a browser').action(async(id,o)=>{
  const {McpConnection,validateMcpEndpoint}=await import('@bob-local/interactive');
  const {authorizeMcpConnection}=await import('./mcp-oauth.js');
  const {spawn}=await import('node:child_process');
  McpConnection.shape.id.parse(id);
  const timeoutSec=Number(o.timeout);if(!Number.isFinite(timeoutSec)||timeoutSec<=0||timeoutSec>1800)throw Error('Invalid --timeout value');
  const s=state();
  try{
    const conn=(s.get<McpConnectionConfig[]>('mcpConnections')??[]).find(c=>c.id===id);
    if(!conn)throw Error('Configure this connection first');
    validateMcpEndpoint(conn.endpoint);
    const result=await authorizeMcpConnection({
      serverId:id,
      endpoint:conn.endpoint,
      store:s,
      scope:o.scope,
      timeoutMs:timeoutSec*1000,
      onAuthorizationUrl:(url)=>{
        process.stderr.write(`Authorize "${id}" in your browser:\n${url.href}\n`);
        if(o.open!==false){
          const opener=process.platform==='darwin'?'open':process.platform==='win32'?'cmd':'xdg-open';
          const args=process.platform==='win32'?['/c','start','',url.href]:[url.href];
          try{const child=spawn(opener,args,{detached:true,stdio:'ignore'});child.on('error',()=>{});child.unref();}catch{}
        }
      },
    });
    console.log(JSON.stringify(result,null,2));
  }finally{s.close();}
});
mcp.command('tools <id>').description('List tools currently advertised by a configured MCP server').action(async id=>{
  const {McpConnection,validateMcpEndpoint}=await import('@bob-local/interactive');
  const {listMcpServerTools}=await import('./mcp-oauth.js');
  McpConnection.shape.id.parse(id);
  const s=state();
  try{
    const conn=(s.get<McpConnectionConfig[]>('mcpConnections')??[]).find(c=>c.id===id);
    if(!conn)throw Error('Unknown MCP connection');
    validateMcpEndpoint(conn.endpoint);
    const tools=await listMcpServerTools({serverId:id,endpoint:conn.endpoint,store:s});
    console.log(JSON.stringify({serverId:id,endpoint:conn.endpoint,enabled:conn.enabled,tools:tools.map(t=>({...t,allowed:conn.allowedTools.includes(t.name)}))},null,2));
  }finally{s.close();}
});
for(const action of ['enable','disable','remove'] as const)mcp.command(`${action} <id>`).action(async id=>{
  const {McpConnection}=await import('@bob-local/core/contracts');
  const {clearMcpCredentials}=await import('./mcp-oauth.js');
  McpConnection.shape.id.parse(id);const s=state();try{const entries=s.get<McpConnectionConfig[]>('mcpConnections')??[];if(!entries.some(c=>c.id===id))throw Error('Unknown MCP connection');s.set('mcpConnections',action==='remove'?entries.filter(c=>c.id!==id):entries.map(c=>c.id===id?{...c,enabled:action==='enable'}:c));if(action==='remove')clearMcpCredentials(s,id);console.log(`${action}: ${id}`);}finally{s.close();}
});
const modules=cli.command('module',{hidden:true}).description('Validated separate Durable packages; installation, defaults and conversation selections are distinct');
modules.command('migrate <id> <directory>').description('Explicit native document migration on a new staged state; original and backup retained').requiredOption('--replace <exact-previous-version>').requiredOption('--backup <new-directory>').requiredOption('--destination <new-directory>').option('--trust-backend-code','Explicitly trust unrestricted backend-account code',false).action(async(id,directory,o)=>{
 if(!o.trustBackendCode)throw Error('Explicit --trust-backend-code is required');
 const {migrateCustomModule}=await import('./custom-migration.js');
 const s=state();try{console.log(JSON.stringify(await migrateCustomModule(s,id,directory,o.replace,o.backup,o.destination)));}finally{s.close();}
});
modules.command('list').action(async()=>{const {moduleCatalog,moduleState}=await import('./modules.js');const s=state();try{const configured=moduleState(s);console.log(JSON.stringify(moduleCatalog(s).map(m=>({...m,available:true,installed:configured.installed.includes(m.id),defaultSelected:configured.defaults.includes(m.id),registration:'Inspect through the paired client; CLI configuration is not proof of a running service.'})),null,2));}finally{s.close();}});
modules.command('import <id> <directory>').description('Import explicitly trusted built ESM code; no scripts/downloads. Exact host dependencies only. Replacement does not imply a schema migration.').requiredOption('--backup <new-directory>','Verified quiescent pre-change backup, including custom package code').option('--trust-backend-code','Explicitly trust unrestricted backend-account code').option('--replace <exact-previous-version>','Replace this exact existing custom version; restore backup for rollback').action(async(id,directory,o)=>{
 if(!o.trustBackendCode)throw Error('Explicit --trust-backend-code is required; custom modules are not sandboxed');
 const {backupState}=await import('./recovery.js'),{openRuntime}=await import('./runtime.js'),{importCustomModule}=await import('./custom-modules.js');
 const s=state();try{await backupState(s,o.backup);const runtime=await openRuntime(s,undefined,undefined,{resume:false});try{console.log(JSON.stringify(await importCustomModule(s,runtime,id,directory,o.replace)));}finally{await runtime.close();}}finally{s.close();}
});
for(const action of ['install','remove','enable','disable'] as const)modules.command(`${action} <id>`).option('--version <exact>','Validated package version','0.1.0').action(async(id,o)=>{
 const {moduleCatalog,changeModule}=await import('./modules.js'),{openRuntime}=await import('./runtime.js');
 const s=state();try{if(moduleCatalog(s).find(m=>m.id===id)?.version!==o.version)throw Error('Unvalidated module version; no change made');const runtime=await openRuntime(s,undefined,undefined,{resume:false});try{console.log(JSON.stringify(await changeModule(s,runtime,action,id)));}finally{await runtime.close();}}finally{s.close();}
});
const peers=cli.command('peer',{hidden:true}).description('Explicit one-way backend trust; unrelated to device pairing or native child ownership');
peers.command('list').action(async()=>{const {listPeers}=await import('./peer-config.js');const s=state();try{console.log(JSON.stringify(listPeers(s),null,2));}finally{s.close();}});
peers.command('grant <origin-backend-id>').requiredOption('--name <name>').requiredOption('--endpoint <origin>','This destination backend HTTPS origin').requiredOption('--output <file>','New owner-only credential handoff file').option('--read <ids>','Comma-separated readable conversation IDs','').option('--message <ids>','Comma-separated writable conversation IDs','').option('--dev-loopback','Isolated loopback test only',false).action(async(peerId,o)=>{
 const {grantPeer}=await import('./peer-config.js');
 const ids=(value:string)=>value?value.split(',').map(v=>Number(v.trim())):[];
 const s=state();try{console.log(JSON.stringify(grantPeer(s,{peerId,name:o.name,endpoint:o.endpoint,read:ids(o.read),message:ids(o.message),output:resolve(o.output),devLoopback:o.devLoopback})));}finally{s.close();}
});
peers.command('connect <handoff-file>').requiredOption('--name <name>').option('--dev-loopback','Isolated loopback test only',false).action(async(file,o)=>{const {connectPeer}=await import('./peer-config.js');const s=state();try{console.log(JSON.stringify(connectPeer(s,resolve(file),o.name,o.devLoopback)));}finally{s.close();}});
peers.command('revoke <id>').requiredOption('--direction <direction>','inbound or outbound').action(async(id,o)=>{if(!['inbound','outbound'].includes(o.direction))throw Error('Specify inbound or outbound');const {revokePeer}=await import('./peer-config.js');const s=state();try{console.log(JSON.stringify(revokePeer(s,id,o.direction)));}finally{s.close();}});
const delegation=cli.command('delegation',{hidden:true}).description('Bob-native Advanced Delegation; validated settings apply to new chats');
delegation.command('config').option('--show','Show configured mode/routes, never credentials').option('--set <file>','Merge a validated JSON configuration patch; - reads stdin').option('--mode <mode>','default, model_map or profile_routes').action(async o=>{
 const {describeDelegation,readDelegationConfig,saveDelegationConfig}=await import('./delegation-config.js');
 const s=state();try{
  if(o.show&&(o.set||o.mode))throw Error('Use --show separately from edits');
  if(!o.set&&!o.mode){console.log(describeDelegation(readDelegationConfig(s)));return;}
  let patch:unknown={};
  if(o.set){let input='';if(o.set==='-'){for await(const chunk of process.stdin){input+=chunk;if(input.length>500000)throw Error('Delegation configuration too large');}}else{if(statSync(resolve(o.set)).size>500000)throw Error('Delegation configuration too large');input=readFileSync(resolve(o.set),'utf8');}try{patch=JSON.parse(input);}catch{throw Error('Invalid delegation JSON; credential values must be supplied separately with delegation secret');}}
  if(!patch||typeof patch!=='object'||Array.isArray(patch))throw Error('Delegation patch must be a JSON object');
  if(o.mode)patch={...patch,mode:o.mode};
  const {createBackendModels}=await import('./backend-models.js');
  const saved=await saveDelegationConfig(s,createBackendModels(s),patch);console.log(describeDelegation(saved));console.log('Saved for new chats; live inference not verified. Existing chat schemas were not changed.');
 }finally{s.close();}
});
delegation.command('behavior').description('Owner opt-in and deterministic helper bounds; off by default').option('--show','Show behavior and profile tool filters').option('--set <file>','Validated JSON patch; - reads stdin').option('--enabled <on|off>','Standing owner opt-in; never overrides allowSubagents:false').action(async o=>{
 const {describeDelegationBehavior,readDelegationBehavior,saveDelegationBehavior}=await import('./delegation-behavior.js');
 const s=state();try{
  if(o.show&&(o.set||o.enabled))throw Error('Use --show separately from edits');
  let patch:Record<string,unknown>={};
  if(o.set){let input='';if(o.set==='-'){for await(const chunk of process.stdin){input+=chunk;if(input.length>50000)throw Error('Behavior configuration too large');}}else{if(statSync(resolve(o.set)).size>50000)throw Error('Behavior configuration too large');input=readFileSync(resolve(o.set),'utf8');}try{patch=JSON.parse(input);}catch{throw Error('Invalid behavior JSON');}if(!patch||typeof patch!=='object'||Array.isArray(patch))throw Error('Behavior patch must be an object');}
  if(o.enabled){if(!['on','off'].includes(o.enabled))throw Error('Use --enabled on or off');patch.enabled=o.enabled==='on';}
  const config=o.set||o.enabled?saveDelegationBehavior(s,patch).config:readDelegationBehavior(s);
  console.log(describeDelegationBehavior(config));console.log(JSON.stringify({profileTools:config.profileTools}));
 }finally{s.close();}
});
delegation.command('secret <name>').description('Store a dedicated profile/endpoint API key from stdin, never argv or configuration JSON').action(async name=>{
 let key='';for await(const chunk of process.stdin){key+=chunk;if(key.length>10000)throw Error('Credential too long');}
 const {setDelegationSecret}=await import('./delegation-config.js');
 const s=state();try{setDelegationSecret(s,name,key);console.log('Dedicated delegation credential stored; live inference not verified.');}finally{s.close();}
});
try{await cli.parseAsync();}catch(error){
 const {TerminalCancelled,terminalText}=await import('./terminal-ui.js');
 console.error(terminalText(error instanceof Error?error.message:String(error)));
 process.exitCode=error instanceof TerminalCancelled?130:1;
}
