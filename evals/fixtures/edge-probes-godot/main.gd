extends Control
# Known answers for the edge probes. Movement reads the engine's key state,
# which Godot releases about 250 ms after the app loses focus; `held` follows
# key events, which see no release. The viewport is stretched 2x, so clicks
# test the probe's mapping from viewport to window.

var held := {}
var x := 160.0
var repeats := 0
var clicks: Array = []
var focused := true
var play_again := Rect2(200, 140, 80, 24)


func _ready():
	add_to_group("game_state")
	$Player.add_to_group("player")
	$Restart.pressed.connect(func(): clicks.append("Restart"))
	print("TELEMETRY " + JSON.stringify({"e": "start"}))


func _notification(what):
	if what == NOTIFICATION_APPLICATION_FOCUS_OUT:
		focused = false
	elif what == NOTIFICATION_APPLICATION_FOCUS_IN:
		focused = true


func _input(ev):
	if ev is InputEventKey:
		var code := OS.get_keycode_string(ev.keycode)
		if ev.echo:
			repeats += 1
		elif ev.pressed:
			held[code] = true
		else:
			held.erase(code)
	elif ev is InputEventMouseButton and ev.pressed and ev.button_index == MOUSE_BUTTON_LEFT:
		if play_again.has_point(ev.position):
			clicks.append("Play again")
		elif not $Restart.get_global_rect().has_point(ev.position):
			clicks.append("point %d,%d" % [roundi(ev.position.x), roundi(ev.position.y)])


func _process(_delta):
	if Input.is_key_pressed(KEY_RIGHT):
		x += 1.0
	if Input.is_key_pressed(KEY_LEFT):
		x -= 1.0
	$Player.position = Vector2(x, 150)
	queue_redraw()


func _draw():
	draw_rect(Rect2(Vector2.ZERO, size), Color(0.06, 0.12, 0.19))
	draw_rect(Rect2(x - 5, 145, 10, 10), Color(0.88, 0.75, 0.25))
	draw_rect(play_again, Color(0.25, 0.38, 0.5))


func get_state() -> Dictionary:
	var keys := held.keys()
	keys.sort()
	return {"held": keys, "engine_left": Input.is_key_pressed(KEY_LEFT), "x": x, "repeats": repeats,
		"clicks": clicks.duplicate(), "focused": focused}


func get_buttons() -> Array:
	return [{"label": "Play again", "x": play_again.position.x, "y": play_again.position.y,
		"w": play_again.size.x, "h": play_again.size.y}]
