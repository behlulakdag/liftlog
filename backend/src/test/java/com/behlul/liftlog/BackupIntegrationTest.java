package com.behlul.liftlog;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** The phone's daily copy end to end: real security, schema and PostgreSQL (Testcontainers). */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(TestcontainersConfiguration.class)
class BackupIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private JsonMapper jsonMapper;

    @Test
    void aBackupIsReadBackByItsOwnerOnly() throws Exception {
        mockMvc.perform(get("/api/v1/backup")).andExpect(status().isUnauthorized());
        String token = register();
        String stranger = register();
        String data = "{\"note\":\"çok iyi \\\"set\\\"\"}";

        send(get("/api/v1/backup"), token, null).andExpect(status().isNoContent());
        save(token, 0, data).andExpect(status().isOk()).andExpect(jsonPath("$.revision").value(1));

        send(get("/api/v1/backup"), token, null).andExpect(status().isOk())
                .andExpect(jsonPath("$.revision").value(1))
                .andExpect(jsonPath("$.data").value(data))
                .andExpect(jsonPath("$.legacy").doesNotExist());
        send(get("/api/v1/backup?since=1"), token, null).andExpect(status().isNoContent());
        send(get("/api/v1/backup"), stranger, null).andExpect(status().isNoContent());
    }

    @Test
    void aDeviceThatMissedABackupCannotOverwriteIt() throws Exception {
        String token = register();
        save(token, 0, "{\"from\":1}").andExpect(status().isOk());
        save(token, 0, "{\"from\":2}").andExpect(status().isConflict());
        save(token, 1, "{\"from\":2}").andExpect(status().isOk()).andExpect(jsonPath("$.revision").value(2));
        save(token, 1, "{\"from\":3}").andExpect(status().isConflict());
        send(get("/api/v1/backup"), token, null).andExpect(jsonPath("$.data").value("{\"from\":2}"));
    }

    @Test
    void ofDevicesSavingAtTheSameTimeExactlyOneWins() throws Exception {
        String token = register();
        save(token, 0, "{}").andExpect(status().isOk());
        try (ExecutorService threads = Executors.newFixedThreadPool(4)) {
            Callable<Integer> attempt = () -> save(token, 1, "{}").andReturn().getResponse().getStatus();
            List<Integer> statuses = threads.invokeAll(List.of(attempt, attempt, attempt, attempt)).stream()
                    .map(BackupIntegrationTest::result).toList();
            assertThat(statuses).containsExactlyInAnyOrder(200, 409, 409, 409);
        }
    }

    @Test
    void theFirstBackupReplacesTheNameFriendsSee() throws Exception {
        String token = register();
        save(token, 0, "{}").andExpect(status().isOk());
        send(get("/api/v1/profile"), token, null).andExpect(jsonPath("$.displayName").value("Phone name"));
    }

    @Test
    void rejectsABackupWithoutTrainingFacts() throws Exception {
        send(put("/api/v1/backup"), register(), Map.of("baseRevision", 0, "data", "{}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void aMissingRequestParameterIsTheCallersMistake() throws Exception {
        send(get("/api/v1/program"), register(), null).andExpect(status().isBadRequest());
    }

    @Test
    void legacyDataHasEverythingLoggedBeforeAndNothingOfOthers() throws Exception {
        String token = register();
        String stranger = register();
        JsonNode exercises = body(send(get("/api/v1/exercises"), token, null));
        long squat = idOf(exercises, "Squat");
        long custom = body(send(post("/api/v1/exercises"), token,
                Map.of("name", "Garage Press", "muscleGroup", "Shoulders", "bodyweight", false))).path("id").asLong();
        send(post("/api/v1/exercises"), stranger, Map.of("name", "Secret Move", "muscleGroup", "Legs", "bodyweight", false));
        long strangerWorkout = body(send(post("/api/v1/workouts"), stranger, Map.of("workoutDate", "2026-10-01", "notes", "secret note"))).path("id").asLong();
        send(post("/api/v1/workouts/" + strangerWorkout + "/sets"), stranger, Map.of("exerciseId", squat, "reps", 5, "weightKg", 321));

        long routine = body(send(post("/api/v1/routines"), token, Map.of("name", "Push", "exercises", List.of(
                Map.of("exerciseId", custom, "sets", 3, "targetReps", 10),
                Map.of("exerciseId", squat, "sets", 4, "targetReps", 5))))).path("id").asLong();
        long workout = body(send(post("/api/v1/routines/" + routine + "/start"), token, Map.of("workoutDate", "2026-10-02"))).path("id").asLong();
        send(post("/api/v1/workouts/" + workout + "/sets"), token, Map.of("exerciseId", squat, "reps", 5, "weightKg", 102.5, "rpe", 8.5));
        send(post("/api/v1/nutrition/entries"), token, Map.of("entryDate", "2026-10-02", "name", "Ayran", "caloriesKcal", 80, "proteinG", 4.5));
        send(post("/api/v1/water/days/2026-10-02/add"), token, Map.of("deltaMl", 500));
        send(put("/api/v1/weight/2026-10-02"), token, Map.of("weightKg", 82.4));
        send(put("/api/v1/program/goals/" + squat + "?today=2026-10-02"), token, Map.of("targetKg", 140));

        JsonNode legacy = body(send(get("/api/v1/backup?legacy=true"), token, null).andExpect(status().isOk()
        ).andExpect(jsonPath("$.revision").value(0))).path("legacy");

        assertThat(legacy.toString()).doesNotContain("Secret Move", "secret note", "321");
        assertThat(legacy.path("profile").path("bodyWeightKg").asDouble()).isEqualTo(82.4);
        assertThat(legacy.path("avatar").isNull()).isTrue();
        assertThat(legacy.path("routines").get(0).path("exercises").get(0).path("exerciseId").asLong()).isEqualTo(custom);
        assertThat(legacy.path("workouts").get(0).path("routineId").asLong()).isEqualTo(routine);
        assertThat(legacy.path("workouts").get(0).path("workoutDate").asString()).isEqualTo("2026-10-02");
        JsonNode set = legacy.path("sets").get(0);
        assertThat(set.path("weightKg").asDouble()).isEqualTo(102.5);
        assertThat(set.path("rpe").asDouble()).isEqualTo(8.5);
        assertThat(legacy.path("foodEntries").get(0).path("name").asString()).isEqualTo("Ayran");
        assertThat(legacy.path("water").get(0).path("waterMl").asInt()).isEqualTo(500);
        assertThat(legacy.path("weights").get(0).path("date").asString()).isEqualTo("2026-10-02");
        assertThat(legacy.path("goals").get(0).path("targetKg").asDouble()).isEqualTo(140);
        // Built-ins are included, because the phone matches them by name
        assertThat(idOf(legacy.path("exercises"), "Bench Press")).isPositive();
    }

    @Test
    void theGroupComparesTheNumbersOfTheLastBackup() throws Exception {
        String owner = register();
        String friend = register();
        String code = body(send(post("/api/v1/lol/group"), owner, Map.of("name", "Gym"))).path("inviteCode").asString();
        send(post("/api/v1/lol/group/join"), friend, Map.of("code", code)).andExpect(status().isOk());
        save(owner, 0, "{}").andExpect(status().isOk());

        String training = "/api/v1/group/training?days=7&today=2026-10-16";
        // A backup does not opt anybody in
        send(get(training), friend, null).andExpect(jsonPath("$.members[0].workouts").doesNotExist());
        send(put("/api/v1/profile/share-training"), owner, Map.of("enabled", true)).andExpect(status().isOk());
        send(get(training), friend, null)
                .andExpect(jsonPath("$.members[0].displayName").value("Phone name"))
                .andExpect(jsonPath("$.members[0].workouts").value(1))
                .andExpect(jsonPath("$.members[0].sets").value(12))
                .andExpect(jsonPath("$.members[0].totalVolumeKg").value(5400.5))
                .andExpect(jsonPath("$.members[0].best[1].estimated1rmKg").value(140));
    }

    private ResultActions save(String token, long baseRevision, String data) throws Exception {
        return send(put("/api/v1/backup"), token, Map.of("baseRevision", baseRevision, "data", data, "training", Map.of(
                "displayName", "Phone name",
                "workouts", List.of(Map.of("date", "2026-10-15", "sets", 12, "volumeKg", 5400.5)),
                "best", Map.of("Squat", 140))));
    }

    private ResultActions send(MockHttpServletRequestBuilder request, String token, Object body) throws Exception {
        request.header(HttpHeaders.AUTHORIZATION, "Bearer " + token);
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(jsonMapper.writeValueAsString(body));
        }
        return mockMvc.perform(request);
    }

    private JsonNode body(ResultActions result) throws Exception {
        return jsonMapper.readTree(result.andExpect(status().is2xxSuccessful()).andReturn().getResponse().getContentAsByteArray());
    }

    private String register() throws Exception {
        String credentials = jsonMapper.writeValueAsString(Map.of(
                "email", "backup-" + UUID.randomUUID() + "@liftlog.test", "password", "a-long-test-password"));
        return body(mockMvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON).content(credentials)))
                .path("token").asString();
    }

    private static long idOf(JsonNode exercises, String name) {
        for (JsonNode exercise : exercises) {
            if (exercise.path("name").asString().equals(name)) {
                return exercise.path("id").asLong();
            }
        }
        throw new AssertionError(name + " is missing");
    }

    private static <T> T result(Future<T> future) {
        try {
            return future.get();
        } catch (Exception e) {
            throw new AssertionError(e);
        }
    }
}
