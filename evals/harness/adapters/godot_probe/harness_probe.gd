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


func _process(_delta):
	t_proc0 = Time.get_ticks_usec()
	if Engine.get_process_frames() < start_frame:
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
	if frame >= start_frame and _now_ms() >= duration_ms:
		get_tree().quit()
