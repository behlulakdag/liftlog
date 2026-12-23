package com.behlul.liftlog.repository;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

/** Plain SQL: a backup is one opaque text per user, so there is nothing for Hibernate to map or track. */
@Repository
public class BackupRepository {

    public record StoredBackup(long revision, String data) {
    }

    public record StoredTraining(Long userId, String json) {
    }

    private final JdbcClient jdbc;

    public BackupRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<Long> findRevision(Long userId) {
        return jdbc.sql("SELECT revision FROM backups WHERE user_id = :userId")
                .param("userId", userId).query(Long.class).optional();
    }

    public Optional<StoredBackup> find(Long userId) {
        return jdbc.sql("SELECT revision, data FROM backups WHERE user_id = :userId")
                .param("userId", userId).query(StoredBackup.class).optional();
    }

    public List<StoredTraining> findTrainingOf(Collection<Long> userIds) {
        if (userIds.isEmpty()) {
            return List.of();
        }
        return jdbc.sql("SELECT user_id, training AS json FROM backups WHERE user_id IN (:userIds)")
                .param("userIds", userIds).query(StoredTraining.class).list();
    }

    /**
     * Replaces revision {@code base} (0 = there is none yet). The check and the write are one statement, so of two
     * devices saving at once exactly one succeeds.
     *
     * @return false when the stored revision is another one
     */
    public boolean replace(Long userId, long base, String data, String training) {
        String sql = base == 0
                ? """
                  INSERT INTO backups (user_id, revision, data, training)
                  VALUES (:userId, :base + 1, :data, CAST(:training AS jsonb))
                  ON CONFLICT (user_id) DO NOTHING
                  """
                : """
                  UPDATE backups SET revision = revision + 1, data = :data, training = CAST(:training AS jsonb),
                                     updated_at = now()
                  WHERE user_id = :userId AND revision = :base
                  """;
        return jdbc.sql(sql).param("userId", userId).param("base", base).param("data", data)
                .param("training", training).update() == 1;
    }

    /**
     * Everything the user logged while the server still was the only copy, as one JSON document built by
     * PostgreSQL itself: one round trip instead of a request per workout.
     */
    public String legacyData(Long userId) {
        return jdbc.sql("""
                SELECT json_build_object(
                  'profile', (SELECT json_build_object(
                      'displayName', u.display_name, 'heightCm', u.height_cm, 'bodyWeightKg', u.body_weight_kg,
                      'shareTraining', u.share_training, 'calorieGoalKcal', u.calorie_goal_kcal,
                      'proteinGoalG', u.protein_goal_g, 'waterGoalMl', u.water_goal_ml, 'glassMl', u.glass_ml,
                      'blockStart', u.block_start_date, 'blockWeeks', u.block_weeks,
                      'weightGoalKg', u.weight_goal_kg, 'weightGoalStartKg', u.weight_goal_start_kg)
                    FROM users u WHERE u.id = :userId),
                  'avatar', (SELECT json_build_object('contentType', a.content_type,
                                                      'base64', translate(encode(a.data, 'base64'), E'\\n', ''))
                    FROM user_avatars a WHERE a.user_id = :userId),
                  -- Built-in exercises travel by name: their ids differ between databases
                  'exercises', (SELECT coalesce(json_agg(json_build_object(
                      'id', e.id, 'name', e.name, 'muscleGroup', e.muscle_group, 'bodyweight', e.bodyweight,
                      'custom', e.user_id IS NOT NULL)), '[]')
                    FROM exercises e
                    WHERE e.user_id = :userId OR e.user_id IS NULL),
                  'routines', (SELECT coalesce(json_agg(json_build_object('id', r.id, 'name', r.name, 'exercises',
                      (SELECT coalesce(json_agg(json_build_object('exerciseId', re.exercise_id, 'sets', re.sets,
                                                                  'targetReps', re.target_reps) ORDER BY re.position), '[]')
                       FROM routine_exercises re WHERE re.routine_id = r.id))), '[]')
                    FROM routines r WHERE r.user_id = :userId),
                  'workouts', (SELECT coalesce(json_agg(json_build_object(
                      'id', w.id, 'workoutDate', w.workout_date, 'notes', w.notes, 'routineId', w.routine_id)), '[]')
                    FROM workouts w WHERE w.user_id = :userId),
                  'sets', (SELECT coalesce(json_agg(json_build_object(
                      'id', s.id, 'workoutId', s.workout_id, 'exerciseId', s.exercise_id, 'setOrder', s.set_order,
                      'reps', s.reps, 'weightKg', s.weight_kg, 'rpe', s.rpe, 'durationSec', s.duration_sec,
                      'distanceM', s.distance_m, 'calories', s.calories)), '[]')
                    FROM workout_sets s JOIN workouts w ON w.id = s.workout_id WHERE w.user_id = :userId),
                  'foodEntries', (SELECT coalesce(json_agg(json_build_object(
                      'id', f.id, 'entryDate', f.entry_date, 'name', f.name, 'caloriesKcal', f.calories_kcal,
                      'proteinG', f.protein_g, 'carbsG', f.carbs_g, 'fatG', f.fat_g, 'grams', f.grams)), '[]')
                    FROM food_entries f WHERE f.user_id = :userId),
                  'water', (SELECT coalesce(json_agg(json_build_object('date', d.entry_date, 'waterMl', d.water_ml)), '[]')
                    FROM water_days d WHERE d.user_id = :userId),
                  'weights', (SELECT coalesce(json_agg(json_build_object('date', e.entry_date, 'weightKg', e.weight_kg)), '[]')
                    FROM weight_entries e WHERE e.user_id = :userId),
                  'goals', (SELECT coalesce(json_agg(json_build_object(
                      'exerciseId', g.exercise_id, 'startKg', g.start_kg, 'targetKg', g.target_kg)), '[]')
                    FROM lift_goals g WHERE g.user_id = :userId)
                )::text
                """).param("userId", userId).query(String.class).single();
    }
}
