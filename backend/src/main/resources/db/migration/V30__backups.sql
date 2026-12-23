-- The app keeps its data on the phone; the server only holds the latest copy of it, one per user.
CREATE TABLE backups (
    user_id    BIGINT    PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    -- Goes up with every backup. A device must name the revision it last saw, so it can never overwrite a
    -- backup from another device without having merged it first.
    revision   BIGINT    NOT NULL,
    -- The phone's tables as JSON. The server never looks inside, so a new app version needs no migration here.
    data       TEXT      NOT NULL,
    -- The few numbers friends in the same group may compare (dates, set counts, volume, best lifts)
    training   JSONB     NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT now()
);
