begin;

-- Cloudmersive-backed professional evidence intake is limited to 3.5 MB
-- per file. Existing bucket privacy and MIME restrictions remain unchanged.
update storage.buckets
   set file_size_limit = 3500000
 where id = 'a-doctor-evidence';

do $$
begin
  if not exists (
    select 1 from storage.buckets
     where id = 'a-doctor-evidence'
       and public = false
       and file_size_limit = 3500000
       and allowed_mime_types = array['application/pdf','image/jpeg','image/png']
  ) then
    raise exception 'DOCTOR_EVIDENCE_BUCKET_POLICY_MISMATCH';
  end if;
end $$;

commit;
