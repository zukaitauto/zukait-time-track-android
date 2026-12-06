# Shared state API inventory

Source baseline 5c046e5829f37cb8e854e058da3601d5cc2411ab, supabase/functions/workshop-api/index.ts. Static inspection only; not exhaustive database or client inventory.

| Route | Source lines | Dependency |
|---|---|---|
| employee_time_action | 1923–1944 | snapshot read and compact/full commit |
| time_management | 1957–1967 | full snapshot and compact/full commit |
| mechanical_time_management | 1482 | mechanical commit with state and live projection |
| manager_job_full_edit | 2001–2005 | full snapshot and commit |
| job_card_edit | 2042–2059 | snapshot and staff/manager commit |
| qc_delivery | 2088–2104 | snapshot and invoice/full commit |
| insurance_lpo | 1773 | full commit |
| reception_vehicle_movement | 1787 | full commit |
| reception_promise_date | 1794–1803 | snapshot and full commit |
| receptionist delivery | 1825–1832 | snapshot and full commit |
| estimate_delete_draft | 1850–1856 | snapshot and full commit |
| sublet_add/edit | 2072–2078 | snapshot and full commit |
| save | 2533–2623 | generic snapshot/sections commit |
| load | 2139–2146 | snapshot read |
| backup | 2665 | snapshot read |

Cutover blocker: generic save and other snapshot writers must not overwrite row-authoritative timer records. Inventory SQL callees, triggers, client writers and restore paths before enabling row writes. Verify compatible reads, including backup and reporting. No runtime changes authorized by this document.
