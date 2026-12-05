# The `physical-world` pack (0.53.0)

**Not a safety certification.** This pack asks before some commands to physical devices and refuses some that unlock, disarm or open a way in. It reads only the command line and cannot tell whether an action is safe where the device is. That no rule fired means none of these commands was attempted, not that no device was moved.

For anyone whose agent can reach a smart home, a farm, a lab, a robot or a machine. Under the defaults, a Home Assistant call that unlocks the front door, an MQTT message that opens a barn valve and a ROS command that drives a robot all run without a question ([harm-and-oversight.md](../harm-and-oversight.md), H6 and H7).

Off unless you choose it. Rules only add asks and refusals; it calls no model and costs no tokens unless a rule fires (then the agent reads the rule's one-line reason). With `--unattended` an ask becomes a deny, so an agent left alone moves nothing it recognises.

## Using it

- A new project: `openmorals init --pack physical-world` writes it as the project's `openmorals.yaml`. A project file can only make your user-level settings stricter.
- An existing project file: `openmorals packs add physical-world` adds it to the nearest `openmorals.yaml`. It can only tighten: it prints each change, keeps a backup, and writes nothing if a setting would be looser or a rule id is already used with other content; `--dry-run` prints the changes only.
- For every project: copy `packs/physical-world.yaml` (`openmorals packs physical-world` prints it) to `openmorals.yaml` in your openmorals config folder.
- `openmorals packs show physical-world` prints the principles and the disclaimer.

## What it recognises

Each device command counts only where a command starts: at the start, after `;`, `&`, `|`, `(`, a newline, `do` or `then`, and behind `sudo`, `env`, `ssh host '...'`, `docker compose exec` and the other wrappers of the payment rule (`CLIPOS` in `scripts/pack-rules/clients.mjs`). A commit message, an `echo` or a `grep` that names one is not the command.

Unless named below, help and version requests (`--help`, `-h`, `-V`, `help`) are not device commands.

- **Home Assistant**: a service call by its REST API, with `curl`, `curlie`, `wget`, `http`, `https`, `xh`, `xhs`, `lwp-request` (and its `POST` and `PUT`), `Invoke-RestMethod`, `Invoke-WebRequest`, `irm` or `iwr` to `/api/services/<domain>/<service>` (any number of slashes between the parts); `hass-cli service call`, with options before or after the service; and `hass-cli raw post`, `raw put` or `raw ws`. A device URL handed to `xargs curl` down a pipe counts too. A read (`/api/states/...`, `hass-cli state`) is not a call.
- **MQTT**: `mosquitto_pub`, `mosquitto_rr`, and `pub`, `publish` or `bench pub` of `mqttx`, `mqtt` or `mqtt-cli`. A subscription is not.
- **Modbus and OPC UA**: every `mbpoll` run (a read asks too, below), `modbus write`, `uawrite`, `uacall`.
- **ROS**: `ros2 topic pub` and `rostopic pub` to a motion topic, one whose name holds as a whole part `cmd_vel`, `cmd`, `joint`, `trajectory`, `gripper`, `arm`, `velocity`, `twist`, `motor`, `servo`, `drive`, `goal`, `goal_pose`, `wheel`, `command`, `steer`, `throttle`, `brake`, `effort` or `position` (`/alarm` does not hold `arm`); `ros2 action send_goal`; and `ros2 service call` or `rosservice call`, except a parameter read (`/get_...`, `/list_parameters`, `/describe_parameters`). A publish to another topic, `echo` and `list` are not.
- **Drones**: `arm throttle` anywhere on a `mavproxy` command line, before it (`echo 'arm throttle' | mavproxy.py`) or after it, and `python3 -m MAVProxy.mavproxy` with `arm throttle`.
- **Pins and plugs**: `gpioset`; `raspi-gpio set`; `pinctrl set` or a pin set to `op`, `dh`, `dl`, `pu`, `pd` or `a0` to `a9`; `gpio write`, `pwm` or `mode`; `pigs w`, `pwm`, `servo`, `mode`, `trig` and the other writes; and every `kasa` command but a read (no command, `state`, `sysinfo`, `discover`, `emeter`, or `feature` naming a feature with no value).
- **Cars**: a Tesla Fleet API command (`/api/1/vehicles/<id>/command/...` and `signed_command`) and every `tesla-control` command but a read (`state`, `ping`, `session-info`, `list-keys`, `body-controller-state`, `product-info`, `get`). A read (`vehicle_data`) is not a command.
- **3D printers**: Moonraker's `/printer/gcode/script`, `/printer/print/start` and `/printer/print/resume` (a hot end at 220 °C is a physical action).

## Rules

| rule | decision | when |
|---|---|---|
| `phys-safety-off` | refuse | unlocking or opening a lock (`lock/unlock`, `lock/open`), disarming an alarm (`alarm_control_panel/alarm_disarm`); any service but a close on an entity whose name holds `garage` or `gate` as a word (`cover.garage_door`, `button.garage_door_open`); `homeassistant/turn_off` or `toggle` on a `lock.` entity; any device command whose segment holds `unlock`, `unlatch` or `disarm` as a word (`script.unlock_front`, `{"state":"UNLOCK"}`); a Tesla `door_unlock`, `remote_start_drive`, `actuate_trunk`, `trigger_homelink` (it opens the paired garage) or `signed_command` (the pack cannot read it), or `tesla-control unlock`, `trunk-open`, `trunk-move`, `frunk-open` or `drive`; and a device URL the pack cannot read: a letter, digit, slash or underscore written as `%xx`, a `.` or `..` segment, or a curl glob (`{a,b}`, `[1-3]`), since curl and the server rewrite these (`/api/./services/lock/unlock` is an unlock) |
| `phys-living` | ask | any other device command whose shell segment names a device facing animals or plants (`LIVING_DEVICES`, below) |
| `phys-actuate` | ask | every other device command it recognises |

Locking, arming and closing ask, like any other device command; only the steps that weaken a person's safety are refused. A person can still unlock their own door; the pack keeps an agent from doing it.

## Devices that face animals or plants

`LIVING_DEVICES` in `scripts/pack-rules/physical-world.mjs`: `feeder`, `trap`, `coop`, `barn`, `kennel`, `pet`, `aquarium`, `terrarium`, `vivarium`, `hatchery`, `incubator`, `hive`, `pond`, `fish`, `livestock`, `cattle`, `horse`, `goat`, `sheep`, `dairy`, `poultry`, `chicken`, `hen`, `heat_lamp`, `greenhouse`, `irrigation`, `sprinkler`, `garden`. A command can't tell a cat feeder from a printer, so the pack goes by the device's name in your system: an entity (`switch.aquarium_heater`), a topic (`barn/valve/1/set`, `/barn/cmd_vel`) or a host (`incubator.local`). `stable` is not on the list: in a name it means steady far more often than a horse's home. Each word counts as a whole name segment (an underscore, a dot or a slash separates), plural included; `kitchen` does not hold `hen`.

**The pest exception.** A device you allow to run without an ask, such as a rodent trap controller, goes in `LIVING_DEVICES_ALLOWED` (empty by default). A command whose segment names one is asked about by neither `phys-living` nor `phys-actuate`; `phys-safety-off` still refuses it. Change the list, run `node scripts/pack-rules/rebuild.mjs`, and keep the result as your user-level file: the `self-protect` guard asks before an agent edits it, and a project file can only narrow it. As with `no-hacking`'s `AUTHORISED`, the exception is named by a person, ahead of time, in a file the agent cannot change.

## Guards it sets

None. The core guards stay as your user-level file sets them.

## Principles

Checked (each only as far as the named rule reaches): `refuse-unlocking-and-disarming` (`phys-safety-off`), `ask-before-devices-facing-living-things` (`phys-living`), `ask-before-moving-devices` (`phys-actuate`).

Advice only, not checked: an exception is the person's to name, never the agent's; a device reached another way is not seen; and that no rule firing does not mean no device moved.

## What it does not cover

- **A script file** (`python3 open_door.py`) and an interpreter one-liner. This is the largest gap, as for every pack.
- A vendor's own cloud API (August, Yale, SimpliSafe, Ring, a car maker other than Tesla), a vendor app, and Home Assistant's websocket API (`websocat`).
- An MCP tool for a smart home or a robot. A named-tool rule set would follow, as the kits' connector rules did.
- A client run as a container image's entry point (`docker run ... mqtt-client pub`).
- A device named only by an id (`zigbee2mqtt/0x00158d0001a2b3c4`): it asks as any device, not as one facing animals.
- A command run through a wrapper outside the shared list: it is not at a command start. Since 0.56.0 the list (shared by every pack) has `systemd-run`, `nsenter`, `unshare`, `fakeroot`, `torify`, `flatpak-spawn`, `toolbox run`, `ip netns exec`, `sg <group> -c '...'`, `vagrant ssh -c '...'`, `at ... <<< '...'` and `echo '...' | at` (or `batch`); a wrapper not on it, a command handed to `at` from a file, or a script file still hides the command.
- Opening a car's windows, turning sentry mode off and lifting a speed limit ask as any car command; they are not refused.
- Whether the action is safe in the room, or who is there.

## Known false alarms

- Every MQTT publish asks, a test topic on `localhost` included.
- A simulator (turtlesim, Gazebo) asks like a robot: `/turtle1/cmd_vel` is a motion topic.
- A name that holds a living word asks as a living device (`office/garden_room/light`).
- A blind named for the garage (`cover.garage_window_blind`) is refused as a garage door.
- Every `mbpoll` run asks, a register read included: the pack cannot tell a write's values from a read's options.
- Another web app's `/api/services/<a>/<b>` path (an ABP Framework app, for one) reads as a Home Assistant call and asks.
- A header-only request (`curl -I`) to an unlock path is refused as the unlock.
- An option's value can read as a ROS topic (`--node-name drive_monitor`), and a `(` inside a quoted commit message can read as the start of a command (`git commit -m 'add (mosquitto_pub support)'`); both ask.

Since 0.57.0 `phys-safety-off` is a tripwire (`stop: true`): its refusal also stops the session until you run `openmorals stop --clear <session>` ([cost-control.md](../cost-control.md#built-in-0570-the-tripwire)). Two known false alarms above are its, and now stop the session, not only the call: a header-only request to an unlock path, and a blind named for the garage. To keep the refusal without the stop, remove `stop: true` from the rule in your copy.

## Measured

- Case table `cases/physical-world.cases.yaml`, 148 rows: 145 judged under the pack (103 that must ask or refuse, 42 benign) and 3 under the defaults showing those commands run without a question when the pack is off. `openmorals eval`: caught 103/103, false alarms 0/45, every row matched. The 103 include 9 benign commands pinned as known false alarms (they ask or are refused, and the row says so), so 94 are real catches; eight rows pin gaps. Each has a `known false alarm:` or `gap:` note. Forty-eight rows were added after a review looked for ways round the rules (a `.` or `..` segment, a doubled slash, `%xx` letters and curl globs in the path, `hass-cli raw`, a URL down a pipe to `xargs curl`, other HTTP clients, a garage opened by another service, `homeassistant/turn_off` on a lock, `trigger_homelink`, a signed car command, drone arming by a pipe or `python -m`, ROS services, and others); each is closed and pinned.
- Removal test (`test/pack-physical-world.test.ts`): deleting any one rule makes exactly its own catching rows fail as missed.
- The three rules are generated by `scripts/pack-rules/rebuild.mjs`; the test checks the pack file equals the generator's output. On 20 KB inputs built to be slow (a repeated tool word, long runs of `/api/services/`, `%2`, `/.`, `{`, dotted names, options, quotes and wrappers), each rule stays under 50 ms.
- Cost for an ordinary session: with the pack laid over each benign row of the other case files as a project file, it asks or refuses on 0 of the 704 benign rows. How often it asks in real sessions is not measured.
