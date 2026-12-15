-- One mentor bot per robot: the old "mentors" robot is now "mentors-green" (the mentors' green bot),
-- and "mentors-orange" is new. Move everything already recorded for "mentors" to "mentors-green".
UPDATE captures     SET robot_id = 'mentors-green' WHERE robot_id = 'mentors';
UPDATE deliveries   SET robot_id = 'mentors-green' WHERE robot_id = 'mentors';
UPDATE commits      SET robot_id = 'mentors-green' WHERE robot_id = 'mentors';
UPDATE measurements SET robot_id = 'mentors-green' WHERE robot_id = 'mentors';
DELETE FROM robot_profiles WHERE robot_id = 'mentors-green' AND EXISTS (SELECT 1 FROM robot_profiles WHERE robot_id = 'mentors');
UPDATE robot_profiles SET robot_id = 'mentors-green' WHERE robot_id = 'mentors';
