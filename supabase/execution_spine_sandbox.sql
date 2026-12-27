-- Apply after execution_spine_tool_contract.sql when provisioning private mission outputs.
-- This function can only park a claimed write. It cannot decide an approval or certify a result.
create or replace function public.spine_park_sandbox(
 p_tenant text, p_mission uuid, p_subtask uuid, p_owner uuid, p_hash text, p_candidate jsonb
) returns void language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.spine_leases where tenant_id=p_tenant and mission_id=p_mission
   and owner=p_owner and expires_at>now() for update;
 if not found then raise exception 'LEASE_LOST'; end if;
 update public.spine_tool_runs set status='uncertain', result=p_candidate
   where tenant_id=p_tenant and mission_id=p_mission and subtask_id=p_subtask
     and request_hash=p_hash and request->>'name'='sandbox_write_file' and status='running';
 if not found then raise exception 'TOOL_RUN_NOT_RUNNING'; end if;
 insert into public.spine_events(tenant_id,mission_id,operation) values(p_tenant,p_mission,
   jsonb_build_object('op','sandbox_reconciliation_required','subtask',p_subtask,
     'request_hash',p_hash,'candidate_present',p_candidate is not null));
end $$;
revoke all on function public.spine_park_sandbox(text,uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.spine_park_sandbox(text,uuid,uuid,uuid,text,jsonb) to service_role;
