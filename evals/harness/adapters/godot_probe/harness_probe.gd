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
	sampler = Sampler.new()
	sampler.probe = self
	add_child(sampler)
	if realtime:
		RenderingServer.frame_post_draw.connect(_pace)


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
	while next_event < events.size() and float(events[next_event]["t"]) <= t:
		var e = events[next_event]
		var ev := InputEventKey.new()
		var kc := _keycode(str(e["code"]))
		ev.keycode = kc
		ev.physical_keycode = kc
		ev.pressed = bool(e["down"])
		Input.parse_input_event(ev)
		sent.append([e["code"], 1 if e["down"] else 0])
		next_event += 1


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
	print("HARNESS ", JSON.stringify(rec))
	if not interactive and frame >= start_frame and _now_ms() >= duration_ms:
		get_tree().quit()
