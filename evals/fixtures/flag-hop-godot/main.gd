extends Node2D
# Reference platformer for checking the harness. config.json holds the knobs the
# scripted runner rewrites per arm: input_delay_ms, accel_time, and juice
# (0 none, 1 medium, 2 extreme; source canon C2). Extreme is excessive on
# purpose but never strobes.

const RUN_SPEED := 300.0
const GRAVITY := 1800.0
const JUMP_V := -720.0
const START := Vector2(80, 400)

var cfg := {"input_delay_ms": 0, "accel_time": 0.0, "juice": 0}
var juice := 0
var trail: CPUParticles2D
var state := "title"
var game_time := 0.0
var held := {}
var queue: Array = []
var jump_requested := false
var shake := 0.0
var player: CharacterBody2D
var cam: Camera2D
var title: CanvasLayer
var msg: Label


func tel(e: String, extra := {}):
	var d := {"e": e}
	d.merge(extra)
	print("TELEMETRY " + JSON.stringify(d))


func _ready():
	var f := FileAccess.open("res://config.json", FileAccess.READ)
	if f:
		cfg.merge(JSON.parse_string(f.get_as_text()), true)
	juice = int(cfg.juice)
	RenderingServer.set_default_clear_color(Color(0.09, 0.11, 0.17))
	for s in [[0, 700], [820, 1350], [1480, 1900], [2040, 2400], [2520, 3000]]:
		_platform(Rect2(s[0], 440, s[1] - s[0], 120), Color(0.32, 0.55, 0.3))
	for r in [Rect2(560, 330, 150, 18), Rect2(1250, 320, 160, 18), Rect2(1960, 330, 150, 18)]:
		_platform(r, Color(0.45, 0.42, 0.6))
	var flag := Area2D.new()
	var fs := CollisionShape2D.new()
	var fr := RectangleShape2D.new()
	fr.size = Vector2(24, 120)
	fs.shape = fr
	flag.add_child(fs)
	var pole := ColorRect.new()
	pole.size = Vector2(6, 120)
	pole.position = Vector2(-3, -60)
	pole.color = Color(0.9, 0.9, 0.9)
	flag.add_child(pole)
	var cloth := ColorRect.new()
	cloth.size = Vector2(40, 26)
	cloth.position = Vector2(3, -60)
	cloth.color = Color(0.95, 0.25, 0.3)
	flag.add_child(cloth)
	flag.position = Vector2(2880, 380)
	flag.body_entered.connect(_on_goal)
	add_child(flag)

	player = CharacterBody2D.new()
	player.add_to_group("player")
	var ps := CollisionShape2D.new()
	var pr := RectangleShape2D.new()
	pr.size = Vector2(28, 40)
	ps.shape = pr
	player.add_child(ps)
	var body := ColorRect.new()
	body.size = Vector2(28, 40)
	body.position = Vector2(-14, -20)
	body.color = Color(0.98, 0.62, 0.2)
	player.add_child(body)
	cam = Camera2D.new()
	cam.limit_left = 0
	cam.limit_bottom = 560
	player.add_child(cam)
	player.position = START
	add_child(player)
	cam.make_current()
	if juice == 2:
		trail = CPUParticles2D.new()
		trail.amount = 120
		trail.lifetime = 0.8
		trail.spread = 180.0
		trail.initial_velocity_min = 20.0
		trail.initial_velocity_max = 90.0
		trail.scale_amount_min = 3.0
		trail.scale_amount_max = 6.0
		trail.color = Color(1, 0.8, 0.3)
		trail.emitting = false
		player.add_child(trail)

	title = CanvasLayer.new()
	var t := Label.new()
	t.text = "FLAG HOP\nArrows to run, Space to jump. Enter to start. R restarts."
	t.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	t.position = Vector2(180, 200)
	t.size = Vector2(600, 120)
	t.add_theme_font_size_override("font_size", 28)
	title.add_child(t)
	add_child(title)
	var hud := CanvasLayer.new()
	msg = Label.new()
	msg.position = Vector2(180, 120)
	msg.size = Vector2(600, 80)
	msg.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	msg.add_theme_font_size_override("font_size", 30)
	msg.visible = false
	hud.add_child(msg)
	add_child(hud)


func _platform(r: Rect2, color: Color):
	var b := StaticBody2D.new()
	var s := CollisionShape2D.new()
	var rect := RectangleShape2D.new()
	rect.size = r.size
	s.shape = rect
	s.position = r.size / 2
	b.add_child(s)
	var v := ColorRect.new()
	v.size = r.size
	v.color = color
	b.add_child(v)
	b.position = r.position
	add_child(b)


func _action(k: int) -> String:
	match k:
		KEY_LEFT, KEY_A:
			return "left"
		KEY_RIGHT, KEY_D:
			return "right"
		KEY_SPACE, KEY_UP, KEY_W:
			return "jump"
		KEY_ENTER, KEY_KP_ENTER:
			return "start"
		KEY_R:
			return "restart"
	return ""


func _unhandled_input(event):
	if not (event is InputEventKey) or event.echo:
		return
	var a := _action(event.keycode)
	if a == "":
		return
	if cfg.input_delay_ms > 0:
		queue.append([game_time + cfg.input_delay_ms / 1000.0, a, event.pressed])
	else:
		_apply(a, event.pressed)


func _apply(a: String, pressed: bool):
	held[a] = pressed
	if not pressed:
		return
	if a == "restart":
		_start()
	elif (a == "start" or a == "jump") and state != "playing":
		_start()
	elif a == "jump":
		jump_requested = true


func _start():
	state = "playing"
	player.position = START
	player.velocity = Vector2.ZERO
	title.visible = false
	msg.visible = false
	jump_requested = false
	tel("start")


func _popup(text: String, at: Vector2):
	var l := Label.new()
	l.text = text
	l.position = at
	l.add_theme_font_size_override("font_size", 34)
	l.modulate = Color(1, 0.9, 0.3)
	add_child(l)
	var tw := create_tween()
	tw.tween_property(l, "position", at + Vector2(0, -80), 0.9)
	tw.parallel().tween_property(l, "modulate:a", 0.0, 0.9)
	tw.tween_callback(l.queue_free)


func _burst(at: Vector2, color: Color, amount := 24):
	var p := CPUParticles2D.new()
	p.one_shot = true
	p.emitting = true
	p.amount = amount
	p.lifetime = 0.6
	p.explosiveness = 1.0
	p.spread = 180.0
	p.initial_velocity_min = 120.0
	p.initial_velocity_max = 320.0
	p.gravity = Vector2(0, 600)
	p.scale_amount_min = 4.0
	p.scale_amount_max = 7.0
	p.color = color
	p.position = at
	add_child(p)
	get_tree().create_timer(1.5).timeout.connect(p.queue_free)


func _process(delta):
	game_time += delta
	while queue.size() > 0 and queue[0][0] <= game_time:
		var q = queue.pop_front()
		_apply(q[1], q[2])
	shake = max(0.0, shake - delta * (1.0 if juice == 2 else 3.0))
	var amp := 14.0 * shake
	if juice == 2:
		amp = 40.0 * shake + (6.0 if state == "playing" else 0.0)
		var h := fmod(game_time * 0.3, 1.0)
		RenderingServer.set_default_clear_color(Color.from_hsv(h, 0.5, 0.2))
		if trail:
			trail.emitting = state == "playing"
	cam.offset = Vector2(randf_range(-1, 1), randf_range(-1, 1)) * amp


func _physics_process(delta):
	if state != "playing":
		return
	var dir := float(held.get("right", false)) - float(held.get("left", false))
	var target := dir * RUN_SPEED
	if cfg.accel_time > 0:
		player.velocity.x = move_toward(player.velocity.x, target, RUN_SPEED / cfg.accel_time * delta)
	else:
		player.velocity.x = target
	player.velocity.y += GRAVITY * delta
	if jump_requested and player.is_on_floor():
		player.velocity.y = JUMP_V
		tel("jump")
		if juice == 1:
			_burst(player.position + Vector2(0, 20), Color(1, 1, 1))
		elif juice == 2:
			_burst(player.position + Vector2(0, 20), Color(1, 1, 1), 150)
			shake = 1.0
			_popup("JUMP!", player.position + Vector2(-30, -60))
	jump_requested = false
	player.move_and_slide()
	if player.position.y > 700:
		tel("death")
		if juice >= 1:
			shake = 1.0
			_burst(Vector2(player.position.x, 560), Color(1, 0.4, 0.3), 24 if juice == 1 else 200)
		player.position = START
		player.velocity = Vector2.ZERO


func _on_goal(b):
	if b == player and state == "playing":
		state = "won"
		tel("goal")
		msg.text = "You reached the flag!\nPress R or Enter to play again."
		msg.visible = true
		if juice >= 1:
			shake = 0.6
			_burst(player.position, Color(1, 0.9, 0.3), 24 if juice == 1 else 250)
