-- Synthetic only. Run inside a rollback transaction or a disposable database.
INSERT INTO public.staff_credentials(user_id,display_name,role,department,password_hash,password_salt,active,must_change)
SELECT id,name,role,dept,gen_random_uuid()::text,gen_random_uuid()::text,true,false FROM (VALUES
 ('qa-b4-b5-manager','Manager','Manager','Management'),
 ('qa-b4-b5-supervisor','Supervisor','Supervisor','Workshop'),
 ('qa-b4-b5-purchaser','Purchaser','Purchaser','Workshop'),
 ('qa-b1-emp-b5-1','A Working','Employee','Denter'),
 ('qa-b1-emp-b5-2','B Paused','Employee','Painter'),
 ('qa-b1-emp-b5-3','C Waiting','Employee','Denter'),
 ('qa-b1-emp-b5-4','D Available','Employee','Denter'),
 ('qa-b1-emp-b5-5','E On leave','Employee','Denter')
) f(id,name,role,dept);
INSERT INTO public.staff_sessions(user_id,token_hash)
SELECT user_id,'b5-token-'||user_id FROM public.staff_credentials WHERE user_id LIKE 'qa-b4-b5-%' OR user_id LIKE 'qa-b1-emp-b5-%';

INSERT INTO qa_b1.management_jobs(id,department,record) VALUES
 ('qa-b1-job-b5','Bodyshop','{"no":"qa-b1-job-b5","registrationKey":"QA123","reg":"QA123","vehicle":"QA Vehicle","status":"Open"}'),
 ('qa-b1-job-b5-other','Bodyshop','{"no":"qa-b1-job-b5-other","status":"Open"}');
INSERT INTO qa_b1.assignment_records(id,record,source_revision,record_position)
SELECT 'qa-b1-assignment-b5-'||n,jsonb_build_object('id','qa-b1-assignment-b5-'||n,
 'job',job,'emp','qa-b1-emp-b5-'||e,'suggested',60,'completed',done,'rework',repeat,
 'idealRegistrationKey','QA123','completedAt',CASE WHEN done THEN 1796185800000 END,
 'assignedAt',1796184000000),1,n FROM (VALUES
 (1,1,'qa-b1-job-b5',false,false),(2,2,'qa-b1-job-b5',false,false),(3,3,'ID001',false,false),
 (4,4,'qa-b1-job-b5',true,false),(5,4,'ID001',true,false),(6,4,'qa-b1-job-b5-other',true,true)
) f(n,e,job,done,repeat);
INSERT INTO qa_b1.session_records(id,record,source_revision,record_position)
SELECT 'qa-b1-session-b5-'||n,jsonb_build_object('id','qa-b1-session-b5-'||n,
 'assignmentId','qa-b1-assignment-b5-'||a,'job',job,'emp','qa-b1-emp-b5-'||e,
 'start',1796184000000+offset_ms,'end',1796184000000+end_ms,'paused',paused,
 'finished',end_ms IS NOT NULL AND NOT paused,'rework',n=6),1,n FROM (VALUES
 (1,1,1,'qa-b1-job-b5',0,NULL::bigint,false),(2,2,2,'qa-b1-job-b5',0,1800000,true),
 (3,3,3,'ID001',0,NULL,false),(4,4,4,'qa-b1-job-b5',0,1800000,false),
 (5,5,4,'ID001',1800000,3600000,false),(6,6,4,'qa-b1-job-b5-other',3600000,5400000,false)
) f(n,a,e,job,offset_ms,end_ms,paused);
