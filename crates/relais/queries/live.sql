SELECT c.id AS device, json_group_array(json_array(
        a.admin,p.id,p.name,p.summary,p.spaces,m.role,v.version
      ) ORDER BY p.id) AS scope
      FROM credentials c JOIN accounts a ON c.account=a.id
      LEFT JOIN projects p ON a.admin=1 OR EXISTS(
        SELECT 1 FROM memberships u WHERE u.project=p.id AND u.account=c.account)
      LEFT JOIN memberships m ON m.project=p.id AND m.account=c.account
      LEFT JOIN project_activity v ON v.project=p.id
      WHERE c.id IN (SELECT value FROM json_each(?)) AND c.kind IN ('device','web')
        AND c.expires>? AND (c.parent IS NULL OR EXISTS(
          SELECT 1 FROM credentials parent WHERE parent.id=c.parent AND parent.kind='device' AND parent.expires>?))
      GROUP BY c.id
