/** AGY uses its own local sign-in. Never forward Bob's provider credentials or arbitrary env overrides. */
export function agyEnvironment(source:NodeJS.ProcessEnv=process.env):NodeJS.ProcessEnv {
 const env:NodeJS.ProcessEnv={};
 for(const key of ['PATH','HOME','USERPROFILE','SystemRoot','WINDIR','XDG_CONFIG_HOME','XDG_DATA_HOME','XDG_RUNTIME_DIR','LANG','LC_ALL','TMPDIR','TEMP','TMP','HTTP_PROXY','HTTPS_PROXY','NO_PROXY','http_proxy','https_proxy','no_proxy','SSL_CERT_FILE','SSL_CERT_DIR'])if(source[key]!==undefined)env[key]=source[key];
 return env;
}
