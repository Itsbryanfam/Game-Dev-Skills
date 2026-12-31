extends Node
# Injected by the evaluation harness through override.cfg; never shipped with a
# game. Replays the input plan at exact frames (movie-maker time is frame-based),
# samples the node in group "player" after every frame, and prints one HARNESS
# line per frame so the adapter can align TELEMETRY lines and captured frames.
#
# The probe runs first in every process and physics step and its Sampler child
# runs last, so the time between them is the game's own script cost.

var events: Array = []
var next_event := 0
var fps := 30.0
var start_frame := 20
var duration_ms := 0.0
var sent: Array = []
var sampler: Node
var realtime := true
var real_t0 := -1
var t_proc0 := 0
var t_phys0 := 0
var phys_us := 0
# Interactive mode (agent players): the harness sends {"frames", "inputs", "shot"}
# over TCP; the probe runs exactly that many frames, then reports and blocks, so
# game time stands still while the agent thinks.
var interactive := false
var tcp: StreamPeerTCP
var frames_left := 0
var sched: Array = []
var pending_shot := ""
var rx := ""
# Edge probes in scripted play: focus moves to another X window and back through
# xdotool, the way a player's alt-tab does, so the engine itself sees it; clicks
# land on buttons found by label; held keys repeat as echo events.
const FOCUS_CYCLE_FRAME := 10
var focus_actions: Array = []
var click_actions: Array = []
var next_focus := 0
var next_click := 0
var focus_enabled := false
var own_wid := ""
var away_wid := ""
var away_title := ""
var away_pid := -1
var app_focused_in := false
var start_focus_reported := false
var focus_notes: Array = []
var clicks_out: Array = []
var lost_out: Array = []
var releases: Array = []
var repeats_sent := 0
var last_state := ""

const KEY_MAP := {
	"ArrowLeft": KEY_LEFT, "ArrowRight": KEY_RIGHT, "ArrowUp": KEY_UP, "ArrowDown": KEY_DOWN,
	"Space": KEY_SPACE, "Enter": KEY_ENTER, "Escape": KEY_ESCAPE, "Tab": KEY_TAB,
	"ShiftLeft": KEY_SHIFT, "ControlLeft": KEY_CTRL,
}


class Sampler extends Node:
	var probe

	func _ready():
		process_priority = 1000000
		process_physics_priority = 1000000
		process_mode = Node.PROCESS_MODE_ALWAYS

	func _physics_process(_delta):
		probe.phys_us += Time.get_ticks_usec() - probe.t_phys0

	func _process(_delta):
		probe.sample()


func _ready():
	process_priority = -1000000
	process_physics_priority = -1000000
	process_mode = Node.PROCESS_MODE_ALWAYS
	var f := FileAccess.open("res://__harness__/plan.json", FileAccess.READ)
	if f == null:
		push_error("HARNESS plan.json missing")
		return
	var plan = JSON.parse_string(f.get_as_text())
	events = plan["events"]
	fps = float(plan.get("fps", 30))
	start_frame = int(plan.get("start_frame", 20))
	duration_ms = float(plan["duration_ms"])
	realtime = bool(plan.get("realtime", true))
	interactive = bool(plan.get("interactive", false))
	if interactive:
		realtime = false
		pending_shot = str(plan.get("first_shot", ""))
		tcp = StreamPeerTCP.new()
		tcp.connect_to_host("127.0.0.1", int(plan["port"]))
		for i in range(2000):
			tcp.poll()
			if tcp.get_status() == StreamPeerTCP.STATUS_CONNECTED:
				break
			OS.delay_msec(5)
	if plan.get("seed") != null:
		seed(int(plan["seed"]))
	for a in plan.get("actions", []):
		if a.has("focus"):
			focus_actions.append(a)
		else:
			click_actions.append(a)
	focus_enabled = bool(plan.get("focus", false))
	if focus_enabled:
		own_wid = str(DisplayServer.window_get_native_handle(DisplayServer.WINDOW_HANDLE))
		away_title = "harness-away-%d" % OS.get_process_id()
		away_pid = OS.create_process("xmessage", ["-title", away_title, "-geometry", "160x40+0+0", "away"])
	sampler = Sampler.new()
	sampler.probe = self
	add_child(sampler)
	if realtime:
		RenderingServer.frame_post_draw.connect(_pace)


func _notification(what):
	match what:
		NOTIFICATION_APPLICATION_FOCUS_OUT:
			focus_notes.append("out")
		NOTIFICATION_APPLICATION_FOCUS_IN:
			focus_notes.append("in")
			app_focused_in = true
		NOTIFICATION_WM_WINDOW_FOCUS_OUT:
			focus_notes.append("window_out")
		NOTIFICATION_WM_WINDOW_FOCUS_IN:
			focus_notes.append("window_in")
		NOTIFICATION_PREDELETE:
			if away_pid > 0:
				OS.kill(away_pid)


func _xdotool(args: Array) -> String:
	var out := []
	OS.execute("timeout", ["3", "xdotool"] + args, out, true)
	return str(out[0]).strip_edges() if out.size() > 0 else ""


func _focus_to(wid: String):
	if wid != "":
		_xdotool(["windowfocus", "--sync", wid])


func _focus_cycle():
	# Under Xvfb the engine counts the app as focused only after a real
	# focus-in, so play starts by sending focus away and straight back.
	for i in range(40):
		away_wid = _xdotool(["search", "--name", away_title]).split("\n")[0]
		if away_wid != "":
			break
		OS.delay_msec(50)
	_focus_to(away_wid)
	_focus_to(own_wid)


func _find_button(pattern: String) -> Dictionary:
	var re := RegEx.new()
	re.compile("(?i)" + pattern)
	var to_window := get_viewport().get_final_transform()
	for n in get_tree().root.find_children("*", "BaseButton", true, false):
		var b := n as BaseButton
		if b == null or not b.is_visible_in_tree() or b.disabled:
			continue
		var label := str(b.get("text")) if b.get("text") != null else ""
		if label == "":
			label = b.tooltip_text
		if re.search(label):
			var center: Vector2 = b.get_global_transform_with_canvas() * (b.size / 2.0)
			return {"pos": to_window * center, "label": label, "via": "control"}
	var gs = get_tree().get_first_node_in_group("game_state")
	if gs and gs.has_method("get_buttons"):
		for d in gs.call("get_buttons"):
			if d is Dictionary and re.search(str(d.get("label", ""))):
				var c := Vector2(float(d["x"]) + float(d["w"]) / 2.0, float(d["y"]) + float(d["h"]) / 2.0)
				return {"pos": to_window * c, "label": str(d["label"]), "via": "hook"}
	return {}


func _mouse(pos: Vector2, down: bool):
	if down:
		var m := InputEventMouseMotion.new()
		m.position = pos
		m.global_position = pos
		Input.parse_input_event(m)
	var e := InputEventMouseButton.new()
	e.button_index = MOUSE_BUTTON_LEFT
	e.pressed = down
	e.position = pos
	e.global_position = pos
	e.button_mask = MOUSE_BUTTON_MASK_LEFT if down else 0
	Input.parse_input_event(e)


func _click(a: Dictionary):
	var target: Dictionary = a["click"]
	var rec := {}
	if target.has("button"):
		rec["button"] = target["button"]
	else:
		rec["point"] = [target["x"], target["y"]]
	if a.get("away", false):
		rec["away"] = true
		clicks_out.append(rec)
		return
	var pos := Vector2.ZERO
	if target.has("button"):
		var found := _find_button(str(target["button"]))
		if found.is_empty():
			rec["missed"] = true
			clicks_out.append(rec)
			return
		pos = found["pos"]
		rec["label"] = found["label"]
		rec["via"] = found["via"]
	else:
		pos = Vector2(float(target["x"]), float(target["y"])) * Vector2(get_window().size)
	_mouse(pos, true)
	releases.append([_now_ms() + float(a.get("hold", 60)), pos])
	rec["x"] = pos.x
	rec["y"] = pos.y
	clicks_out.append(rec)


func _keycode(code: String) -> int:
	if KEY_MAP.has(code):
		return KEY_MAP[code]
	if code.begins_with("Key") and code.length() == 4:
		return OS.find_keycode_from_string(code.substr(3))
	if code.begins_with("Digit"):
		return OS.find_keycode_from_string(code.substr(5))
	return OS.find_keycode_from_string(code)


func _now_ms() -> float:
	return (Engine.get_process_frames() - start_frame) * 1000.0 / fps


func _pace():
	# Movie-maker mode runs as fast as it can render. Sleeping until real time
	# catches up keeps wall-clock-based game code (timers on OS time) honest.
	var frame := Engine.get_process_frames()
	var now := Time.get_ticks_usec()
	if real_t0 < 0:
		real_t0 = now - int(frame * 1000000.0 / fps)
	var target := real_t0 + int(frame * 1000000.0 / fps)
	if now < target:
		OS.delay_usec(target - now)


func _physics_process(_delta):
	t_phys0 = Time.get_ticks_usec()


func _player_xy() -> Array:
	var p = get_tree().get_first_node_in_group("player")
	if p is Node2D or p is Control:
		return [p.global_position.x, p.global_position.y]
	if p is Node3D:
		return [p.global_position.x, -p.global_position.y]
	return []


func _send(d: Dictionary):
	tcp.put_data((JSON.stringify(d) + "\n").to_utf8_buffer())


func _recv() -> Dictionary:
	var waited := 0
	while true:
		tcp.poll()
		var n := tcp.get_available_bytes()
		if n > 0:
			rx += tcp.get_utf8_string(n)
		var i := rx.find("\n")
		if i >= 0:
			var line := rx.substr(0, i)
			rx = rx.substr(i + 1)
			return JSON.parse_string(line)
		if tcp.get_status() != StreamPeerTCP.STATUS_CONNECTED or waited > 1800000:
			return {"quit": true}
		OS.delay_msec(1)
		waited += 1
	return {"quit": true}


func _observe_and_wait():
	var shot := ""
	if pending_shot != "":
		var img := get_viewport().get_texture().get_image()
		if img:
			img.save_jpg(pending_shot, 0.85)
			shot = pending_shot
	var obs := {"f": Engine.get_process_frames(), "t": _now_ms(), "shot": shot}
	var xy := _player_xy()
	if xy.size() == 2:
		obs["x"] = xy[0]
		obs["y"] = xy[1]
	_send(obs)
	var cmd := _recv()
	if cmd.get("quit", false):
		get_tree().quit()
		return
	frames_left = int(cmd.get("frames", 1))
	pending_shot = str(cmd.get("shot", ""))
	var f0 := Engine.get_process_frames()
	for inp in cmd.get("inputs", []):
		sched.append([f0 + int(inp[0]), str(inp[1]), bool(inp[2])])


func _inject(code: String, down: bool):
	var ev := InputEventKey.new()
	var kc := _keycode(code)
	ev.keycode = kc
	ev.physical_keycode = kc
	ev.pressed = down
	Input.parse_input_event(ev)
	sent.append([code, 1 if down else 0])


func _process(_delta):
	t_proc0 = Time.get_ticks_usec()
	if Engine.get_process_frames() < start_frame:
		if focus_enabled and Engine.get_process_frames() == FOCUS_CYCLE_FRAME:
			_focus_cycle()
		return
	if interactive:
		if frames_left <= 0:
			_observe_and_wait()
		var f := Engine.get_process_frames()
		var keep: Array = []
		for s in sched:
			if int(s[0]) <= f:
				_inject(s[1], s[2])
			else:
				keep.append(s)
		sched = keep
		frames_left -= 1
		t_proc0 = Time.get_ticks_usec()
		return
	var t := _now_ms()
	while next_focus < focus_actions.size() and float(focus_actions[next_focus]["t"]) <= t:
		var away: bool = str(focus_actions[next_focus]["focus"]) == "away"
		_focus_to(away_wid if away else own_wid)
		focus_notes.append("set_away" if away else "set_back")
		next_focus += 1
	while next_event < events.size() and float(events[next_event]["t"]) <= t:
		var e = events[next_event]
		next_event += 1
		if e.get("away", false):
			lost_out.append([e["code"], 1 if e["down"] else 0])
			continue
		var ev := InputEventKey.new()
		var kc := _keycode(str(e["code"]))
		ev.keycode = kc
		ev.physical_keycode = kc
		ev.pressed = bool(e["down"])
		ev.echo = bool(e.get("repeat", false))
		Input.parse_input_event(ev)
		if ev.echo:
			repeats_sent += 1
		else:
			sent.append([e["code"], 1 if e["down"] else 0])
	var pending: Array = []
	for r in releases:
		if float(r[0]) <= t:
			_mouse(r[1], false)
		else:
			pending.append(r)
	releases = pending
	while next_click < click_actions.size() and float(click_actions[next_click]["t"]) <= t:
		_click(click_actions[next_click])
		next_click += 1


func sample():
	var frame := Engine.get_process_frames()
	var cost_us := Time.get_ticks_usec() - t_proc0 + phys_us
	phys_us = 0
	var rec := {"f": frame, "t": _now_ms(), "c": cost_us / 1000.0, "w": Time.get_ticks_usec() / 1000.0}
	var p = get_tree().get_first_node_in_group("player")
	if p is Node2D or p is Control:
		rec["x"] = p.global_position.x
		rec["y"] = p.global_position.y
	elif p is Node3D:
		rec["x"] = p.global_position.x
		rec["y"] = -p.global_position.y
		rec["z"] = p.global_position.z
	if sent.size() > 0:
		rec["in"] = sent
		sent = []
	if not start_focus_reported and frame >= start_frame:
		rec["sf"] = {"enabled": focus_enabled, "has_focus": get_window().has_focus(), "app_focus_in": app_focused_in}
		start_focus_reported = true
	if focus_notes.size() > 0:
		rec["fo"] = focus_notes
		focus_notes = []
	if clicks_out.size() > 0:
		rec["ck"] = clicks_out
		clicks_out = []
	if lost_out.size() > 0:
		rec["lost"] = lost_out
		lost_out = []
	if repeats_sent > 0:
		rec["rp"] = repeats_sent
		repeats_sent = 0
	var gs = get_tree().get_first_node_in_group("game_state")
	if gs and gs.has_method("get_state"):
		var st = gs.call("get_state")
		var js := JSON.stringify(st)
		if js != last_state:
			rec["s"] = st
			last_state = js
	print("HARNESS ", JSON.stringify(rec))
	if not interactive and frame >= start_frame and _now_ms() >= duration_ms:
		get_tree().quit()
