begin;
set local role service_role;
do $$
declare
 tenant text:='sandbox-regression';
 m uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); s uuid:=gen_random_uuid();
 worker uuid:=gen_random_uuid();
 req jsonb:='{"name":"sandbox_write_file","arguments":{"filename":"a.txt","content":"ok","format":"text"}}';
 candidate jsonb:='{"raw":{"state":"UNKNOWN"},"evidence":{"request_hash":"fixture"}}';
begin
 if has_function_privilege('authenticated','public.spine_park_sandbox(text,uuid,uuid,uuid,text,jsonb)','execute')
   or has_function_privilege('anon','public.spine_park_sandbox(text,uuid,uuid,uuid,text,jsonb)','execute') then
   raise exception 'browser role may modify ledger';
 end if;
 perform public.spine_lease(tenant,m,worker,false);
 perform public.spine_commit(tenant,m,worker,jsonb_build_array(
  jsonb_build_object('op','insert','kind','missions','id',m,'data',jsonb_build_object('tenant_id',tenant,'mission_id',m,'status','waiting','constraints','{"tool_permissions":["sandbox_write_file"]}'::jsonb)),
  jsonb_build_object('op','insert','kind','tasks','id',t,'data',jsonb_build_object('tenant_id',tenant,'mission_id',m,'task_id',t,'status','blocked','attempts',0,'tool_permissions','["sandbox_write_file"]'::jsonb)),
  jsonb_build_object('op','insert','kind','subtasks','id',s,'data',jsonb_build_object('tenant_id',tenant,'subtask_id',s,'task_id',t,'status','waiting_input','attempts',0,'tool_request',req))
 ));
 if public.spine_start_tool(tenant,m,s,worker,'fixture',req,false) then raise exception 'unapproved start'; end if;
 insert into public.spine_approvals(tenant_id,mission_id,subtask_id,request_hash,request) values(tenant,m,s,'fixture',req);
 perform public.spine_lease(tenant,m,worker,true);
 perform public.spine_decide(tenant,m,s,'fixture','approved','operator');
 perform public.spine_lease(tenant,m,worker,false);
 if not public.spine_start_tool(tenant,m,s,worker,'fixture',req,true) then raise exception 'no start'; end if;
 begin
  perform public.spine_park_sandbox(tenant,m,s,gen_random_uuid(),'fixture',candidate);
  raise exception 'foreign lease accepted';
 exception when others then if sqlerrm<>'LEASE_LOST' then raise;end if;end;
 perform public.spine_park_sandbox(tenant,m,s,worker,'fixture',candidate);
 if not exists(select 1 from public.spine_tool_runs where tenant_id=tenant and subtask_id=s and status='uncertain' and result=candidate)
   or not exists(select 1 from public.spine_events where tenant_id=tenant and mission_id=m and operation->>'op'='sandbox_reconciliation_required')
 then raise exception 'missing uncertainty evidence'; end if;
 if public.spine_start_tool(tenant,m,s,worker,'fixture',req,true) then raise exception 'replay accepted';end if;
 begin
  perform public.spine_finish_tool(tenant,m,s,worker,'fixture',candidate);
  raise exception 'uncertain outcome finalized';
 exception when others then if sqlerrm<>'TOOL_RUN_NOT_RUNNING' then raise;end if;end;
end $$;
reset role;
rollback;
select 'sandbox approvals, lease fencing, uncertainty journal and no replay passed' as result;
