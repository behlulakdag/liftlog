package com.behlul.liftlog.service;

import com.behlul.liftlog.dto.BackupDtos.BackupResponse;
import com.behlul.liftlog.dto.BackupDtos.SaveBackupRequest;
import com.behlul.liftlog.dto.BackupDtos.SavedBackup;
import com.behlul.liftlog.entity.User;
import com.behlul.liftlog.exception.ConflictException;
import com.behlul.liftlog.repository.BackupRepository;
import com.behlul.liftlog.repository.BackupRepository.StoredBackup;
import com.behlul.liftlog.repository.UserRepository;
import com.behlul.liftlog.security.CurrentUserProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

import java.util.Optional;

/**
 * The app works on the phone's own data and sends a copy here about once a day. Copies are swapped with
 * compare-and-set: a device that has not seen the latest revision gets a 409, reads it, merges and tries again.
 */
@Service
public class BackupService {

    private final BackupRepository backupRepository;
    private final UserRepository userRepository;
    private final CurrentUserProvider currentUser;
    private final JsonMapper jsonMapper;

    public BackupService(BackupRepository backupRepository, UserRepository userRepository,
                         CurrentUserProvider currentUser, JsonMapper jsonMapper) {
        this.backupRepository = backupRepository;
        this.userRepository = userRepository;
        this.currentUser = currentUser;
        this.jsonMapper = jsonMapper;
    }

    /**
     * @param since  the revision the device already has
     * @param legacy also return the rows from before the phone kept its own data
     * @return empty when the device is up to date
     */
    @Transactional(readOnly = true)
    public Optional<BackupResponse> load(long since, boolean legacy) {
        Long me = currentUser.currentUserId();
        if (!legacy && backupRepository.findRevision(me).orElse(0L) == since) {
            return Optional.empty();
        }
        StoredBackup stored = backupRepository.find(me).orElse(new StoredBackup(0, null));
        return Optional.of(new BackupResponse(stored.revision(), stored.data(),
                legacy ? backupRepository.legacyData(me) : null));
    }

    @Transactional
    public SavedBackup save(SaveBackupRequest request) {
        Long me = currentUser.currentUserId();
        String training = jsonMapper.writeValueAsString(request.training());
        if (!backupRepository.replace(me, request.baseRevision(), request.data(), training)) {
            throw new ConflictException("A newer backup exists");
        }
        // Friends see this name in the group, and it is only ever edited on the phone
        User user = userRepository.findById(me).orElseThrow();
        user.setDisplayName(request.training().displayName());
        return new SavedBackup(request.baseRevision() + 1);
    }
}
