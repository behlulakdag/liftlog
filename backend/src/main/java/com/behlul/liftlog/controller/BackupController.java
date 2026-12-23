package com.behlul.liftlog.controller;

import com.behlul.liftlog.dto.BackupDtos.BackupResponse;
import com.behlul.liftlog.dto.BackupDtos.SaveBackupRequest;
import com.behlul.liftlog.dto.BackupDtos.SavedBackup;
import com.behlul.liftlog.service.BackupService;
import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/backup")
public class BackupController {

    private final BackupService backupService;

    public BackupController(BackupService backupService) {
        this.backupService = backupService;
    }

    /** 204 when the device already has the latest revision. */
    @GetMapping
    public ResponseEntity<BackupResponse> load(@RequestParam(defaultValue = "0") long since,
                                               @RequestParam(defaultValue = "false") boolean legacy) {
        return backupService.load(since, legacy)
                .map(backup -> ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(backup))
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    /** 409 when another device saved in the meantime. */
    @PutMapping
    public SavedBackup save(@Valid @RequestBody SaveBackupRequest request) {
        return backupService.save(request);
    }
}
