-- 0098: residential events, rooms and room allocations (owner request 2026-12-03).
--
-- An event marked residential gets an Accommodation tab. Rooms carry the
-- allocation rules the owner asked for — age group, registration type,
-- gender and capacity — and each registration may hold at most one room.
--
-- The portal API reads/writes these tables with the server token after the
-- event-area check, so no Directus policy is added for member or public
-- sessions. Database grants stay with directus_app like every other
-- event-owned table.

ALTER TABLE events ADD COLUMN IF NOT EXISTS is_residential boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN events.is_residential IS
  'AFC-1369: residential event. Opens the Accommodation tab and check-in room details.';

CREATE TABLE IF NOT EXISTS event_rooms (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event                uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name                 text NOT NULL,
  building             text,
  gender               text NOT NULL DEFAULT 'mixed'
                         CHECK (gender IN ('male', 'female', 'mixed')),
  capacity             integer NOT NULL CHECK (capacity > 0),
  age_group            text NOT NULL DEFAULT 'mixed'
                         CHECK (age_group IN ('child', 'teen', 'youth', 'adult', 'mixed')),
  participant_category text NOT NULL DEFAULT 'any'
                         CHECK (participant_category IN
                           ('any', 'participant', 'speaker', 'senior_friend', 'volunteer')),
  -- Plain uuid: a room may name a department, but deleting a department must
  -- not be blocked by an accommodation row. The API resolves the name.
  department           uuid,
  notes                text,
  status               text NOT NULL DEFAULT 'active'
                         CHECK (status IN ('active', 'closed')),
  sort_order           integer NOT NULL DEFAULT 0,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_rooms_name_length
    CHECK (char_length(btrim(name)) BETWEEN 1 AND 120)
);

-- Production applied an earlier draft with the department FK; drop it so the
-- departments rollback/probe suites are not blocked by accommodation rows.
ALTER TABLE IF EXISTS event_rooms DROP CONSTRAINT IF EXISTS event_rooms_department_fkey;

CREATE INDEX IF NOT EXISTS event_rooms_event_sort_idx
  ON event_rooms (event, sort_order, name);

CREATE TABLE IF NOT EXISTS event_room_allocations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event          uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  room           uuid NOT NULL REFERENCES event_rooms(id) ON DELETE CASCADE,
  registration   uuid NOT NULL REFERENCES event_registrations(id) ON DELETE CASCADE,
  person         uuid REFERENCES people(id) ON DELETE SET NULL,
  status         text NOT NULL DEFAULT 'allocated'
                   CHECK (status IN ('allocated', 'checked_in', 'checked_out', 'cancelled')),
  allocated_at   timestamptz NOT NULL DEFAULT now(),
  allocated_by   uuid,
  notes          text,
  CONSTRAINT event_room_allocations_one_room
    UNIQUE (event, registration)
);

CREATE INDEX IF NOT EXISTS event_room_allocations_event_idx
  ON event_room_allocations (event, room);
CREATE INDEX IF NOT EXISTS event_room_allocations_registration_idx
  ON event_room_allocations (registration);

GRANT SELECT, INSERT, UPDATE, DELETE ON event_rooms TO directus_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON event_room_allocations TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 20261203_0098 Directus metadata: Directus tables not present.';
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM directus_fields WHERE collection = 'events' AND field = 'is_residential'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('events', 'is_residential', 'boolean', '{}'::jsonb, false, false, 30, 'half',
       'Residential event: shows Accommodation and shares room details at check-in.');
  END IF;

  INSERT INTO directus_collections
    (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('event_rooms', 'bed-double',
     'AFC-1369 residential room inventory: gender, age group, registration type and capacity.',
     true, false, 'all')
  ON CONFLICT (collection) DO NOTHING;

  INSERT INTO directus_collections
    (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('event_room_allocations', 'key-round',
     'AFC-1369 one room per registration, with check-in room lookup.',
     true, false, 'all')
  ON CONFLICT (collection) DO NOTHING;

  DELETE FROM directus_fields
   WHERE collection IN ('event_rooms', 'event_room_allocations');

  INSERT INTO directus_fields
    (collection, field, interface, readonly, hidden, sort, width)
  VALUES
    ('event_rooms', 'id', 'input', true, true, 1, 'full'),
    ('event_rooms', 'event', 'select-dropdown-m2o', false, false, 2, 'full'),
    ('event_rooms', 'name', 'input', false, false, 3, 'full'),
    ('event_rooms', 'building', 'input', false, false, 4, 'half'),
    ('event_rooms', 'gender', 'select-dropdown', false, false, 5, 'half'),
    ('event_rooms', 'capacity', 'input', false, false, 6, 'half'),
    ('event_rooms', 'age_group', 'select-dropdown', false, false, 7, 'half'),
    ('event_rooms', 'participant_category', 'select-dropdown', false, false, 8, 'half'),
    ('event_rooms', 'department', 'select-dropdown-m2o', false, false, 9, 'half'),
    ('event_rooms', 'notes', 'input-multiline', false, false, 10, 'full'),
    ('event_rooms', 'status', 'select-dropdown', false, false, 11, 'half'),
    ('event_rooms', 'sort_order', 'input', false, true, 12, 'half'),
    ('event_rooms', 'created_at', 'datetime', true, true, 13, 'half'),
    ('event_rooms', 'updated_at', 'datetime', true, true, 14, 'half'),
    ('event_room_allocations', 'id', 'input', true, true, 1, 'full'),
    ('event_room_allocations', 'event', 'select-dropdown-m2o', false, false, 2, 'full'),
    ('event_room_allocations', 'room', 'select-dropdown-m2o', false, false, 3, 'full'),
    ('event_room_allocations', 'registration', 'select-dropdown-m2o', false, false, 4, 'full'),
    ('event_room_allocations', 'person', 'select-dropdown-m2o', false, false, 5, 'full'),
    ('event_room_allocations', 'status', 'select-dropdown', false, false, 6, 'half'),
    ('event_room_allocations', 'allocated_at', 'datetime', true, false, 7, 'half'),
    ('event_room_allocations', 'allocated_by', 'select-dropdown-m2o', true, true, 8, 'half'),
    ('event_room_allocations', 'notes', 'input-multiline', false, false, 9, 'full');
END $$;
