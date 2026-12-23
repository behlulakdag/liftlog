package com.behlul.liftlog.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonRawValue;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

public final class BackupDtos {

    /** Characters; decades of training fit, a runaway client does not. */
    public static final int MAX_DATA_LENGTH = 8_000_000;

    private BackupDtos() {
    }

    /**
     * @param baseRevision the revision this copy was merged with; 0 for the first backup
     * @param data         the phone's tables as a JSON string, stored as it is
     */
    public record SaveBackupRequest(@Min(0) long baseRevision,
                                    @NotNull @Size(min = 2, max = MAX_DATA_LENGTH) String data,
                                    @NotNull @Valid TrainingFacts training) {
    }

    /** What the group comparison is computed from. */
    public record TrainingFacts(@Size(max = 100) String displayName,
                                @NotNull @Size(max = 20_000) List<@Valid WorkoutFacts> workouts,
                                @NotNull @Size(max = 10) Map<String, @NotNull @DecimalMin("0") @DecimalMax("10000") BigDecimal> best) {
    }

    public record WorkoutFacts(@NotNull LocalDate date, @Min(0) int sets,
                               @NotNull @DecimalMin("0") BigDecimal volumeKg) {
    }

    /**
     * @param revision 0 when nothing was ever backed up
     * @param data     the stored JSON string, null when nothing was ever backed up
     * @param legacy   the user's rows from before the app kept its own data; only when asked for
     */
    public record BackupResponse(long revision, String data,
                                 @JsonInclude(JsonInclude.Include.NON_NULL) @JsonRawValue String legacy) {
    }

    public record SavedBackup(long revision) {
    }
}
