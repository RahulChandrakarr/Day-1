-- GitHub joins the services a person can link in Settings -> Integrations.
-- The secret is a personal access token; like every other key it lives in the
-- private schema and is read only by server code for the signed-in user.

alter table private.integration_keys
  drop constraint if exists integration_keys_provider_check;

alter table private.integration_keys
  add constraint integration_keys_provider_check
    check (provider in (
      'splitwise', 'freelancer', 'upwork', 'youtube', 'instagram', 'email', 'github'
    ));
