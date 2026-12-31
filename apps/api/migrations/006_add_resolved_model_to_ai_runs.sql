-- Up Migration
ALTER TABLE geo.ai_provider_configs ADD COLUMN last_resolved_model_id varchar(160);
ALTER TABLE geo.ai_runs ADD COLUMN resolved_model_id varchar(160);

-- Down Migration
ALTER TABLE geo.ai_runs DROP COLUMN resolved_model_id;
ALTER TABLE geo.ai_provider_configs DROP COLUMN last_resolved_model_id;
