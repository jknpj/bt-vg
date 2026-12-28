// Declarations only: every /datum/bt_node type under vgstation13's
// code/datums/ai (branch wip/behavior-trees, 1fd004428b) with its vars.
// Proc bodies are left out. vgstation13 is GPL-3.0, like this repository.


/datum/bt_node/ai_behavior
	var/time_between_perform = 0
	var/running = FALSE
	var/next_perform_time = 0
	var/failed_last_perform = FALSE
	var/async_running = FALSE
	var/async_result = null
	var/async_token = 0

/datum/bt_node/ai_behavior/always_succeed

/datum/bt_node/ai_behavior/acquire_target
	var/target_key = BB_TARGET
	var/search_range = 0
	var/target_source_type = /datum/target_source/enemies
	var/list/target_source_config = null
	var/datum/target_source/target_source = null
	var/search_interval = BT_FIND_TARGET_RATE
	var/finder_rank = 0
	var/preempt_lower = FALSE

/datum/bt_node/ai_behavior/move_to_target
	var/target_key = BB_TARGET
	var/max_distance = 30
	var/max_chase_seconds = 0
	var/non_blocking = FALSE
	var/atom/chase_target = null
	var/chase_started = 0
	var/space_ok = TRUE
	var/next_space_check = 0

/datum/bt_node/ai_behavior/attack_target
	var/target_key = BB_TARGET
	var/attack_cooldown = 2 SECONDS

/datum/bt_node/ai_behavior/attack_target/async

/datum/bt_node/ai_behavior/flee_target
	var/target_key = BB_TARGET
	var/flee_distance = 5
	var/max_distance = 30
	var/hold_while_target_alive = FALSE
	var/gate_on_distance = FALSE
	var/use_pawn_retreat_distance = FALSE
	var/non_blocking = FALSE

/datum/bt_node/ai_behavior/flee_target/retreat

/datum/bt_node/ai_behavior/flee_hazard
	var/hazard_type = null
	var/flee_distance = 5
	var/flee_light_range = FALSE
	var/max_distance = 10
	var/search_range = 7
	var/atom/cached_hazard = null
	var/next_scan_time = 0

/datum/bt_node/ai_behavior/speak_line
	var/list/speech_lines = null
	var/speak_chance = 100
	var/cooldown = 5 SECONDS

/datum/bt_node/ai_behavior/use_ability
	var/target_key = BB_TARGET
	var/ability_type = null
	var/datum/ai_ability/ability = null
	var/min_distance = 2
	var/max_distance = 0

/datum/bt_node/ai_behavior/smash_surroundings
	var/cooldown = 2 SECONDS
	var/next_smash_time = 0

/datum/bt_node/ai_behavior/wait
	var/wait_time = 2 SECONDS
	var/end_time = 0

/datum/bt_node/ai_behavior/idle

/datum/bt_node/ai_behavior/require_retreat_distance

/datum/bt_node/ai_behavior/fetch_food
	var/target_key = BB_TARGET
	var/beg_chance = 20
	var/allow_locked = FALSE

/datum/bt_node/ai_behavior/set_blackboard_key
	var/key = null
	var/value = null

/datum/bt_node/ai_behavior/clear_blackboard_key
	var/key = null

/datum/bt_node/ai_behavior/wander
	var/interval = 0
	var/last_pass = 0

/datum/bt_node/ai_behavior/hunt_target
	var/target_key = BB_TARGET
	var/max_distance = 10

/datum/bt_node/ai_behavior/follow_leader
	var/follow_distance = 2
	var/max_distance = 12

/datum/bt_node/ai_behavior/idle_work
	var/cooldown = 2 SECONDS
	var/next_work_time = 0

/datum/bt_node/composite
	var/list/children_typepaths = null
	var/list/children = null

/datum/bt_node/composite/sequence
	var/running_child_index = 0

/datum/bt_node/composite/selector
	var/running_child_index = 0

/datum/bt_node/composite/subplan
	var/success_policy = BT_SUBPLAN_SUCCEED_ON_SUCCESS
	var/failure_policy = BT_SUBPLAN_FAIL_ON_FAILURE
	var/loop_delay = 0
	var/next_loop_time = 0

/datum/bt_node/composite/parallel
	var/success_policy = BT_PARALLEL_SUCCESS_CHILD_ONE
	var/failure_policy = BT_PARALLEL_FAILURE_CHILD_ONE
	var/repeat_secondary = FALSE
	var/repeat_secondary_delay = 0
	var/list/secondary_ready_at = null
	var/finish_on_primary = FALSE
	var/stagger_secondary = FALSE
	var/secondary_phase_seeded = FALSE
	var/list/secondary_running = null
	var/object_search_rate = FALSE

/datum/bt_node/decorator
	var/child_typepath = null
	var/datum/bt_node/child = null
	var/observer_abort = BT_ABORT_NONE
	var/invert = FALSE
	var/child_active = FALSE
	var/ticking_child = FALSE
	var/last_poll_result = null
	var/last_poll_time = 0
	var/polling_interval_deciseconds = 0

/datum/bt_node/decorator/bb_key_exists
	var/key = null

/datum/bt_node/decorator/bb_key_exists/valid_target
	var/source_type = null

/datum/bt_node/decorator/bb_key_equals
	var/key = null
	var/value = null

/datum/bt_node/decorator/bb_key_greater
	var/key = null
	var/threshold = 0

/datum/bt_node/decorator/pawn_health_below
	var/threshold = BT_DEFAULT_HEALTH_THRESHOLD

/datum/bt_node/decorator/override_id_set
	var/override_id = null

/datum/bt_node
	var/execution_index = 0
	var/last_execution_index = 0
	var/datum/ai_controller/owning_controller = null

/datum/bt_node/subtree
	var/behavior_tree_json = null
	var/list/behavior_nodes = null
	var/datum/bt_node/root = null
	var/override_id = null
	var/datum/bt_node/subtree/override_node = null
