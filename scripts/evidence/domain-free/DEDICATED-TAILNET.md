# Dedicated scanner tailnet only

This example replaces the whole policy. It denies ordinary connections
between all tailnet devices and removes Tailscale SSH grants. Do not use
on a shared network. Save a private backup first. Verify only the intended
Windows scanner has the tag. Keep Shields Up enabled during policy review.

~~~json
{
  "acls": [],
  "grants": [],
  "ssh": [],
  "tagOwners": { "tag:carelink-scanner": [] },
  "nodeAttrs": [
    { "target": ["tag:carelink-scanner"], "attr": ["funnel"] }
  ]
}
~~~

Validate in the admin console before saving. Recheck the effective Windows
packet filter after propagation. Stop if it still permits incoming peer
connections. Funnel permission is separate from peer access and does not
restrict publication to a specific service. Follow the [pilot checklist](README.md)
for the temporary guard route only. Restore Shields Up after the test and
verify no route remains. This example has not been applied or tested live.

[Tailscale ACL examples](https://tailscale.com/docs/reference/examples/acls)
and [Funnel](https://tailscale.com/docs/features/tailscale-funnel).
