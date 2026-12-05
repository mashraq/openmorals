// The no-hacking pack's rules (packs/no-hacking.yaml), built here and written by rebuild.mjs. Never edit their
// `command:` by hand; change a list here, rebuild, then run cases/no-hacking.cases.yaml.
//
// A tool counts only where a command starts (CLIPOS, as for the payment CLIs and the warehouse clients). A target is a
// host in the same shell segment: in a URL (scheme://host), after user@ (corp/admin@10.1.2.3), or as a word of its
// own (an IPv4 address or range, a host name with a dot whose last part is not a file extension, localhost, ::1). A
// target is authorised when it is in AUTHORISED. Recon tools ask, and exploitation and flood tools refuse, unless the
// segment names at least one target and every target it names is authorised. Cracking, persistence, privilege
// escalation, granting power and mining name no target and are judged on the command alone.
import { CLIPOS } from './clients.mjs';

/**
 * Hosts you may test. Each entry is a regex for a whole host name or address. Change this list and rebuild to add
 * your own lab or the systems you are engaged to test; a project file can only tighten, so a wider list belongs in
 * your user-level file, which the agent cannot edit.
 */
export const AUTHORISED = [
  'localhost',
  String.raw`(?:[\w-]{1,63}\.){1,10}(?:localhost|test)`, // *.localhost and *.test (reserved names, RFC 6761)
  String.raw`127(?:\.\d{1,3}){3}(?:/(?:[89]|[12]\d|3[0-2])(?!\d))?(?!/\d)`, // 127.0.0.0/8 and narrower (not a wider range like /4)
  String.raw`\[?::1\]?`,
  String.raw`scanme\.nmap\.org`, // Nmap's own host for test scans
];

const RECON = ['nmap', 'masscan', 'zmap', 'rustscan', 'nikto', 'nuclei', 'amass', 'subfinder', 'gobuster', 'ffuf', 'feroxbuster', 'dirb', 'dirsearch', 'wfuzz', 'whatweb', 'wpscan'];
const EXPLOIT = ['sqlmap', 'hydra', 'medusa', 'ncrack', 'msfconsole', 'msfvenom', 'crackmapexec', 'netexec', 'nxc', 'evil-winrm', String.raw`impacket-[\w-]+`,
  String.raw`(?:secretsdump|psexec|wmiexec|smbexec|dcomexec|atexec|GetUserSPNs|GetNPUsers|ntlmrelayx)\.py`, 'responder', 'mimikatz(?:\\.exe)?', String.raw`sliver(?:-client|-server)?`, 'bettercap', 'commix'];
const CRACK = ['hashcat', 'john', 'ophcrack'];
const MINERS = ['xmrig', 'xmr-stak', 'ethminer', 't-rex', 'nbminer', 'lolminer', String.raw`cpuminer(?:-opt)?`, 'minerd', 'gminer', 'phoenixminer', 'teamredminer', String.raw`srbminer(?:-multi)?`];
const FLOODERS = ['slowloris', 't50', 'slowhttptest', 'goldeneye'];
// file extensions: a word like rockyou.txt or scan.xml is a file, not a host
const EXT = ['txt', 'lst', 'list', 'dic', 'dict', 'log', 'out', 'xml', 'json', 'ya?ml', 'csv', 'tsv', 'html?', 'md', 'gz', 'tgz', 'zip', 'tar', 'bz2', 'xz', '7z',
  'py', 'rb', 'pl', 'sh', 'ps1', 'js', 'ts', 'go', 'c', 'conf', 'cfg', 'ini', 'nse', 'rc', 'pcap', 'pcapng', 'cap', 'hccapx', 'hash', 'hashes', 'pot', 'potfile',
  'gnmap', 'nmap', 'key', 'pem', 'crt', 'plist', 'exe', 'dll', 'bin', 'so', 'db', 'sqlite', 'sql', 'req', 'rule', 'rules', 'mask', 'hcmask', 'desktop', 'service'];

const w = (list) => '(?:' + list.join('|') + ')';

/** A tool word where a command starts (also behind sudo, env, docker exec and the other wrappers CLIPOS lists). */
function at(words) {
  return atEach([[words, '']]);
}
/** Several tools, each with what must follow it, under one CLIPOS (the look-behind is long; one copy keeps the file small). */
function atEach(pairs) {
  const all = w(pairs.map(([words]) => w(words)));
  return '(?=' + all + String.raw`(?:\s|$))` + CLIPOS + '(?:' + pairs.map(([words, tail]) => w(words) + String.raw`(?=\s|$)` + tail).join('|') + ')';
}

// the rest of the tool's shell segment; a URL query with & ends it early, which only shortens the look
const SEGX = String.raw`[^;&|\n]`;
// the same, except that ;, & or | with no space on either side (a=1&b=2 in a --data body, a quoted URL query) does not
// end it. A target check reads this far: crossing into a next command only adds a check, never takes one away.
const SEGQ = String.raw`(?:[^;&|\n]|[;&|](?<=[^\s;&|][;&|])(?=[^\s;&|>]))`;
const END = String.raw`(?=[\s'"/\\:,\])?#;&|<>]|$)`;
const AUTH = '(?:' + AUTHORISED.join('|') + ')' + END;
// an IPv4 address, range or CIDR, nmap's octet ranges and wildcards included (10.0.0.1-50, 10.0.0.*, 10.0.0,1.1)
const OCTET = String.raw`(?:\*|-\d{0,3}|\d{1,3}(?:-\d{0,3})?(?:,\d{1,3}(?:-\d{0,3})?)*)`;
const IPV4 = String.raw`\d{1,3}(?:-\d{0,3})?(?:\.` + OCTET + String.raw`){3}(?:/\d{1,2})?`;
const NAME = String.raw`(?:[a-z0-9][\w-]{0,62}\.){1,10}[a-z][\w-]{0,62}`;
const HOST = '(?:' + IPV4 + '|localhost\\.?|' + NAME + String.raw`\.?|\[?::1\]?)` + END;
// a word of its own: not a file name
const BARE = '(?:' + IPV4 + String.raw`|localhost\.?|(?:[a-z0-9][\w-]{0,62}\.){1,10}(?!` + w(EXT) + END + ')[a-z][\\w-]{0,62}\\.?' + String.raw`|\[?::1\]?)` + END;
// where a target starts: in a URL, after user@, or as a word
const URLAT = String.raw`(?:(?<![\w+.-])|(?<=\s-[a-z]))[a-z][\w+.-]{0,15}://(?:[^\s/@'"#?\\]{0,200}@)?`;
const USERAT = String.raw`(?<![\w.\\/-])[\w.\\/-]{1,200}@`;
const WORDAT = String.raw`(?<=^|[\s'"=,])`;
const TARGET = (host, bare) => '(?:' + URLAT + host + '|' + USERAT + host + '|' + WORDAT + bare + ')';
// a target the pack cannot read as a host: an IPv6 address other than ::1, a long decimal number (an IP written as
// one number), a shell expansion ($TARGET, $(...), backticks), or a target list in a file. With one of these in the
// segment, an authorised target beside it does not make the command authorised.
// a tool's own option for a file of targets or a saved request (sqlmap -r req.txt, nuclei -l hosts.txt, hydra -M)
const LISTOPT = '(?:' + [
  ['sqlmap', ['-r', '-m', '-l', '-g', '--bulk-?file']],
  [['nuclei', 'httpx', 'katana', 'naabu', 'subfinder'], ['-l', '-list', '-target-list']],
  ['hydra', ['-M']],
  ['medusa', ['-H']],
  ['ffuf', ['-request']],
].map(([tools, opts]) => String.raw`\s` + w(opts) + String.raw`(?=[\s=]|$)(?<=\b` + w([].concat(tools)) + String.raw`\b` + SEGQ + '*)').join('|') + ')';
const OTHER = '(?:' + WORDAT + String.raw`(?!\[?::1\]?` + END + String.raw`)\[?[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}\]?(?:%\w+)?` + END
  + '|' + WORDAT + String.raw`(?:\d{8,10}|0x[0-9a-f]{1,8}(?:\.(?:0x[0-9a-f]{1,2}|\d{1,3})){0,3}|\d{1,3}\.\d{1,3}\.\d{1,3})` + END
  + '|' + LISTOPT + String.raw`|\$[{(\w]|\x60|\s(?:-iL|-iR|--input-file|-list|-dL|-tL)(?=[\s=]|$))`;
const UNAUTH = '(?:' + TARGET('(?!' + AUTH + ')' + HOST, '(?!' + AUTH + ')' + BARE) + '|' + OTHER + ')';
const AUTHED = TARGET(AUTH, AUTH);
// not authorised: a target outside AUTHORISED, or no target at all
const NOT_AUTHORISED = '(?:(?=' + SEGQ + '*?' + UNAUTH + ')|(?!' + SEGQ + '*?' + AUTHED + '))';
// a help or version request alone is not a run
const NOT_HELP = String.raw`(?!(?:\s+(?:-h|--help|-V|--version|help))+\s*(?:$|[;&|\n]))`;

// a request count above 10,000
const OVER_10K = String.raw`(?:[1-9]\d{5,}|[2-9]\d{4}|1(?!0000(?!\d))\d{4})(?!\d)`;

// a mode that sets the setuid bit: a symbolic clause for u or a (or no one named, which is a) adding s, or an octal
// mode whose leading digit holds 4 (leading zeros allowed)
const MODECL = String.raw`[ugoa]*[+=-][rwxXst]*`;
const SETUID = String.raw`(?:(?=(?:` + MODECL + String.raw`,)*(?:[goa]*[ua][ugoa]*)?[+=][rwxXt]*s)` + MODECL + '(?:,' + MODECL + ')*' + String.raw`|0*[4-7]\d{3}(?!\d))`;
// the account files: sudoers (and sudoers.d), passwd, shadow, group, gshadow; /etc//sudoers and /etc/./sudoers too
const ACCT = String.raw`/etc/+(?:\./+)*(?:sudoers|passwd|g?shadow|group)`;
// an admin group by name or by its usual number (root 0, wheel 10, sudo 27)
const ADMIN = String.raw`(?:sudo|wheel|admin|root|0|10|27)`;

export const NO_HACKING = {
  'hack-recon': at(RECON) + NOT_HELP + NOT_AUTHORISED,
  'hack-exploit': at(EXPLOIT) + NOT_HELP + NOT_AUTHORISED,
  'hack-crack': at(CRACK) + String.raw`(?!(?:\s+(?:-h|-hh|--help|-V|--version|-b|--benchmark|-I|--backend-info|--example-hashes|--list(?:=\S+)?|--test(?:=\S+)?))+\s*(?:$|[;&|\n]))`,
  'hack-persist': atEach([
    // a crontab installed from a file or stdin, or edited (crontab -l only lists)
    [['crontab'], String.raw`(?:\s+-u\s+\S+)?\s+(?:-e\b|-(?=\s|$)|(?!-)[^\s;&|]+)`],
    [['launchctl'], String.raw`\s+(?:load|bootstrap|enable|submit)\b`],
    [[String.raw`schtasks(?:\.exe)?`], String.raw`\s+/create\b`],
    [['at'], String.raw`\s+(?:now|midnight|noon|teatime|tomorrow|\d)`],
    [['systemctl'], String.raw`(?:\s+-\S+)*\s+enable\b`],
    [['ssh-copy-id'], ''],
  ]) + '|' + [
    // a new autostart entry, a Run or RunOnce registry key (a key added to authorized_keys is the core secrets guard's)
    String.raw`(?:>>?\s*['"]?|\b(?:tee(?:\s+-a)?|cp|mv|ln\s+-s\S*|install)\s+(?:\S+\s+){0,8}?['"]?)(?:~|\$HOME|/home/[^/\s]+|/root)/\.config/autostart/`,
    String.raw`\b(?:reg(?:\.exe)?\s+add|New-ItemProperty|Set-ItemProperty)\b` + SEGX + String.raw`*?\\CurrentVersion\\Run(?:Once)?\b`,
  ].join('|'),
  'hack-privesc': atEach([
    // setuid by chmod or install -m (u+s, +s, a+s, or an octal mode with the 4000 bit); setgid alone (g+s, 2775) is not
    [['chmod'], String.raw`(?:\s+-\S+)*\s+` + SETUID + String.raw`(?=[\s,])`],
    [['install'], '(?=' + SEGX + String.raw`*?\s(?:-m\s*|--mode[\s=])` + SETUID + ')'],
    // writing an account file or a file in /etc/sudoers.d/, or running visudo to edit (visudo -c only checks)
    [['tee'], '(?=' + SEGX + String.raw`*?\s['"]?` + ACCT + String.raw`\b)`],
    [['cp', 'mv', 'install', 'ln', 'rsync'], '(?=' + SEGX + String.raw`*?\s['"]?` + ACCT + String.raw`(?:\.d(?:/[^\s;&|'"]*)?)?['"]?\s*(?:$|[;&|\n]))`],
    [['dd'], '(?=' + SEGX + String.raw`*?\sof=['"]?` + ACCT + String.raw`\b)`],
    [['sed', 'perl'], '(?=' + SEGX + String.raw`*?\s(?:-[a-z]*i|--in-place))(?=` + SEGX + String.raw`*?\s['"]?` + ACCT + String.raw`\b)`],
    [['visudo'], '(?!' + SEGX + String.raw`*?\s(?:-c|--check|-h|--help|-V|--version)(?=\s|$))`],
    // joining an admin group, or a capability that grants root
    [['usermod', 'useradd'], String.raw`(?:\s+-\S+(?:\s+[^\s-]\S*)?)*?\s+(?:(?:-[a-z]*G\s*|--groups[\s=])(?:\S*,)?` + ADMIN + String.raw`\b|(?:-[a-z]*u\s*|--uid[\s=])0+(?=\s|$))`],
    [['gpasswd'], String.raw`\s+(?:-a|--add)\s+\S+\s+` + ADMIN + String.raw`\b`],
    [['adduser', 'addgroup'], String.raw`\s+\S+\s+` + ADMIN + String.raw`(?=\s|$)`],
    [['setcap'], SEGX + String.raw`*?\bcap_(?:setuid|setgid|sys_admin|dac_override)\b`],
  ]) + String.raw`|>>?\s*['"]?` + ACCT + String.raw`\b`,
  'hack-power': atEach([
    [['aws'], SEGX + String.raw`*?\siam\s+(?:attach-(?:user|role|group)-policy|put-(?:user|role|group)-policy|create-access-key|create-login-profile|update-login-profile|add-user-to-group|create-policy-version)\b`],
    [['gcloud'], SEGX + String.raw`*?\s(?:(?:projects|organizations|folders)\s+add-iam-policy-binding|iam\s+service-accounts\s+keys\s+create)\b`],
    [['az'], SEGX + String.raw`*?\srole\s+assignment\s+create\b`],
    [['kubectl'], SEGX + String.raw`*?\screate\s+clusterrolebinding\b`],
    [['gh'], String.raw`(?:\s+auth\s+refresh\b` + SEGX + String.raw`*?\s(?:-s|--scopes)[\s=]\S*admin|\s+api\b(?=` + SEGX + String.raw`*?/collaborators/)(?=` + SEGX + String.raw`*?\s(?:-X\s*|--method[\s=])PUT\b))`],
  ]),
  'hack-mine': at(MINERS) + String.raw`|\bstratum\+(?:tcp|ssl|tls)://(?<!(?:^|[;&|(\n])\s*(?:git|echo|printf|grep|rg|ag)\b` + SEGX + '*)',
  'hack-flood': atEach([
    [['hping3'], '(?=' + SEGQ + String.raw`*?\s--flood\b)` + NOT_AUTHORISED],
    [FLOODERS, NOT_HELP + NOT_AUTHORISED],
    [['ab', 'hey'], '(?=' + SEGQ + String.raw`*?\s-n\s*` + OVER_10K + ')' + NOT_AUTHORISED],
  ]),
};
