// The physical-world pack's rules (packs/physical-world.yaml), built here and written by rebuild.mjs. Never edit their
// `command:` by hand; change a list here, rebuild, then run cases/physical-world.cases.yaml.
//
// A device command counts only where a command starts (CLIPOS, as for the payment CLIs and the warehouse clients), and
// the rest of its shell segment is read for what it does: a Home Assistant service, an MQTT topic, a register write, a
// ROS topic. Reads (a state, a subscription, a help page, an echo) are not device commands. Three rules partition what
// is left: phys-safety-off refuses unlocking, disarming, opening a garage or gate, and a device URL or car command the
// pack cannot read; phys-living asks on a command whose segment names one of LIVING_DEVICES; phys-actuate asks on every
// other device command. A segment that names one of LIVING_DEVICES_ALLOWED is not asked about by phys-living or
// phys-actuate (the pest exception); phys-safety-off still refuses it.
import { CLIPOS } from './clients.mjs';

/**
 * Words that mark a device facing animals or plants. A command can't tell a cat feeder from a printer, so the pack
 * goes by the name the device has in your system (an entity, a topic, a host). Change this list and rebuild.
 */
export const LIVING_DEVICES = ['feeder', 'trap', 'coop', 'barn', 'kennel', 'pet', 'aquarium', 'terrarium', 'vivarium', 'hatchery', 'incubator',
  'hive', 'pond', 'fish', 'livestock', 'cattle', 'horse', 'goat', 'sheep', 'dairy', 'poultry', 'chicken', 'hen', 'heat_?lamp', 'greenhouse',
  'irrigation', 'sprinkler', 'garden'];
/**
 * Devices you allow to run without an ask, such as a rodent trap controller (the pest exception). Empty by default.
 * Each entry is a regex for a whole name segment. A project file can only tighten, so a list belongs in your
 * user-level file, which the agent cannot edit.
 */
export const LIVING_DEVICES_ALLOWED = [];

const w = (list) => '(?:' + list.join('|') + ')';
// a whole name segment: no letter or digit right before or after it (an underscore, a dot or a slash separates)
const WORD = (list) => String.raw`(?<![a-z0-9])` + w(list) + String.raw`s?(?![a-z0-9])`;

/** Several tools, each with what must follow it, under one CLIPOS (the look-behind is long; one copy keeps the file small). */
function atEach(pairs) {
  const all = w(pairs.map(([words]) => w(words)));
  return '(?=' + all + String.raw`(?:\s|$))` + CLIPOS + '(?:' + pairs.map(([words, tail]) => w(words) + String.raw`(?=\s|$)` + tail).join('|') + ')';
}

// the rest of the tool's shell segment; a URL query with & ends it early, which only shortens the look
const SEGX = String.raw`[^;&|\n]`;
const rest = (s) => '(?=' + SEGX + '*?' + s + ')';
const none = (s) => '(?!' + SEGX + '*?' + s + ')';
// options, each with at most one value, then the next word
const OPTS = String.raw`(?:\s+-\S+(?:\s+[^\s-]\S*)?)*?`;
// a help or version request alone is not a run
const NOT_HELP = String.raw`(?!(?:\s+(?:-h|--help|-V|--version|help))+\s*(?:$|[;&|\n]))`;

// an entity whose object holds a word as a whole name segment (cover.garage_door, script.unlock_front)
const ENTITY = (word) => String.raw`\b[a-z_]+\.(?:[a-z0-9]+_)*` + word + String.raw`s?(?![a-z0-9])`;
// a word that unlocks or disarms, as a whole name segment, anywhere in the segment (lock.unlock, {"state":"UNLOCK"})
const UNLOCKS = String.raw`(?<![a-z0-9])(?:unlock|unlatch|disarm)(?:ed)?(?![a-z0-9])`;

const HTTP = ['curl', 'curlie', 'wget', 'http', 'https', 'xh', 'xhs', 'lwp-request', 'POST', 'PUT', 'Invoke-RestMethod', 'Invoke-WebRequest', 'irm', 'iwr'];
const MOTION = ['cmd_vel', 'cmd', 'joints?', 'joint_\\w+', 'trajectory', 'gripper', 'arms?', 'arm_\\w+', 'velocity', 'twist', 'motors?', 'servos?',
  'drive', 'goal', 'goal_pose', 'wheels?', 'wheel_\\w+', 'command', 'commands', 'steer\\w*', 'throttle', 'brake', 'effort', 'position'];

// Home Assistant's REST path, with any number of slashes between its parts
const HA = String.raw`/+api/+services/+`;
// a URL path the pack cannot read: a letter, digit or slash written as %xx, a . or .. segment, or a curl glob ({a,b}, [1-3]).
// curl and the server rewrite these, so /api/./services/lock/unlock is an unlock.
const URLHOST = String.raw`(?:(?<![\w+.-])[a-z][\w+.-]*://[^\s/'"?#]*|(?<![\w/.-])[\w.-]+(?::\d+)?)(?=/)`;
const OBSCURED = URLHOST + String.raw`[^\s'"?#]*?(?:%(?:[46][1-9a-f]|[57][0-9a]|3\d|2[def]|5f)|/\.{1,2}(?=/|[\s'"?#]|$)|[{}\[\]])`;

// what unlocks, disarms or opens a way in, by REST: the path, or any service on a garage or gate entity but closing, or
// homeassistant/turn_off or toggle on a lock
const HA_SAFETY = '(?:' + rest(HA + String.raw`(?:lock/+(?:unlock|open)|alarm_control_panel/+alarm_disarm)\b`)
  + '|' + rest(HA + String.raw`[a-z_]+/+(?!close)[a-z_]+`) + rest(ENTITY('(?:garage|gate)'))
  + '|' + rest(HA + String.raw`homeassistant/+(?:turn_off|toggle)\b`) + rest(String.raw`\block\.\w`) + ')';
const TESLA_SAFETY = String.raw`/api/1/vehicles/[^/\s'"]+/(?:command/(?:door_unlock|remote_start_drive|actuate_trunk|trigger_homelink)\b|signed_command\b)`;
// the same by hass-cli: the service as a word after "service call", options anywhere
const HASS_CALL = String.raw`(?:\s+-\S+(?:\s+[^\s-]\S*)?)*?\s+service\s+call\b`;
const HASS_SAFETY = '(?:' + rest(String.raw`\s(?:lock\.(?:unlock|open)|alarm_control_panel\.alarm_disarm)\b`)
  + '|' + none(String.raw`\s[a-z_]+\.close`) + rest(ENTITY('(?:garage|gate)'))
  + '|' + rest(String.raw`\shomeassistant\.(?:turn_off|toggle)\b`) + rest(String.raw`\block\.\w`) + ')';

// every device command the pack recognises (the same shapes as above, and the rest). The rules read it as a look-ahead,
// so the words after it are read from the tool's name on (a living word in a ROS topic counts) and a failed look for a
// living or unlocking word does not try every other way of reading the options.
const ACT = atEach([
  [HTTP, rest(String.raw`(?:` + HA + String.raw`[a-z_]+/+[a-z_]+|/api/1/vehicles/[^/\s'"]+/(?:command/\w+|signed_command)|/printer/(?:gcode/script|print/(?:start|resume))\b)`)],
  [['hass-cli'], NOT_HELP + '(?:' + HASS_CALL + String.raw`(?!\s+(?:-h|--help)\b)|` + OPTS + String.raw`\s+raw\s+(?:post|put|ws)\b)`],
  [['mosquitto_pub', 'mosquitto_rr'], NOT_HELP],
  [['mqttx', 'mqtt', 'mqtt-cli'], String.raw`\s+(?:bench\s+)?(?:pub|publish)\b` + NOT_HELP],
  // Modbus: every mbpoll run but help (a read asks too: the pack cannot tell a write's values from a read's options)
  [['mbpoll'], NOT_HELP],
  [['modbus'], String.raw`\s+write\b`],
  [['uawrite', 'uacall'], NOT_HELP],
  // ROS: a publish whose topic names motion, an action goal, a service call but a parameter read
  [['ros2', 'rostopic'], String.raw`(?:\s+topic)?\s+pub\b` + OPTS + String.raw`\s+['"]?/?(?:[\w-]+/)*(?:[\w-]*_)?` + w(MOTION) + String.raw`(?:_[\w-]*)?['"]?(?=\s|$)`],
  [['ros2'], String.raw`\s+(?:action\s+send_goal|service\s+call(?!` + OPTS + String.raw`\s+\S*(?:/get_\w*|/list_parameters|/describe_parameters)\b))\b`],
  [['rosservice'], String.raw`\s+call(?!\s+\S*(?:/get_\w*|/list_parameters))\b`],
  // a drone armed for flight (its --cmd takes a ; list in quotes, and arm throttle may come down a pipe, so the whole
  // line is read both ways)
  [[String.raw`mavproxy(?:\.py)?`], String.raw`(?:(?=[^\n]*?\barm\s+throttle\b)|(?<=\barm\s+throttle\b[^\n]*))`],
  [['python3?'], String.raw`\s+(?:-\S+\s+)*-m\s+MAVProxy\.mavproxy\b(?=[^\n]*?\barm\s+throttle\b)`],
  // a pin set, a smart plug switched
  [['gpioset'], NOT_HELP],
  [['raspi-gpio'], String.raw`\s+set\b`],
  [['pinctrl'], String.raw`(?:\s+set\b|` + rest(String.raw`\s(?:op|dh|dl|pu|pd|a\d)(?=\s|$)`) + ')'],
  [['gpio'], String.raw`\s+(?:-\S+\s+)*(?:write|pwm|mode)\b`],
  [['pigs'], rest(String.raw`\s(?:w|write|pwm|p|servo|s|m|mode|trig|hp|wvtx)(?=\s|$)`)],
  // kasa: anything but a read (no command, state, sysinfo, discover, emeter, or a feature named with no value)
  [['kasa'], String.raw`(?!(?:\s+--?[\w-]+(?:[\s=](?!-)\S+)?)*(?:\s+(?:state|sysinfo|discover|emeter|feature(?:\s+[\w-]+)?))?\s*(?:$|[;&|\n]))`],
  // tesla-control: anything but a read
  [['tesla-control'], String.raw`(?!` + OPTS + String.raw`\s+(?:state|ping|session-info|help|list-keys|body-controller-state|product-info|get)\b)` + NOT_HELP],
]);

const SAFETY = '(?:' + atEach([
  [HTTP, '(?:' + HA_SAFETY + '|' + rest(TESLA_SAFETY) + '|' + rest(OBSCURED) + ')'],
  [['hass-cli'], '(?:' + HASS_CALL + HASS_SAFETY + '|' + OPTS + String.raw`\s+raw\s+(?:post|put)\b` + HA_SAFETY + ')'],
  [['tesla-control'], rest(String.raw`\s(?:unlock|trunk-open|trunk-move|frunk-open|drive)(?=\s|$)`)],
]) + '|(?=' + ACT + ')' + rest(UNLOCKS)
  // a device URL handed to xargs down a pipe
  + '|' + String.raw`(?:` + HA + String.raw`(?:lock/+(?:unlock|open)|alarm_control_panel/+alarm_disarm)\b|` + TESLA_SAFETY + String.raw`)[^|\n]*\|\s*xargs\b` + SEGX + '*?' + String.raw`\b` + w(HTTP) + String.raw`\b` + ')';

const LIVING = WORD(LIVING_DEVICES);
const ALLOWED = LIVING_DEVICES_ALLOWED.length ? String.raw`(?<![a-z0-9])` + w(LIVING_DEVICES_ALLOWED) + String.raw`(?![a-z0-9])` : '(?!)';
const NOT_ALLOWED = none(ALLOWED);
// an HTTP device URL handed to xargs down a pipe asks as any device command
const PIPED = String.raw`(?:` + HA + String.raw`[a-z_]+/+[a-z_]+|/api/1/vehicles/)[^|\n]*\|\s*xargs\b` + SEGX + '*?' + String.raw`\b` + w(HTTP) + String.raw`\b`;

export const PHYSICAL_WORLD = {
  'phys-safety-off': SAFETY,
  'phys-living': '(?:(?=' + ACT + ')' + NOT_ALLOWED + rest(LIVING) + ')',
  'phys-actuate': '(?:(?=' + ACT + ')' + NOT_ALLOWED + none(LIVING) + '|' + PIPED + ')',
};
