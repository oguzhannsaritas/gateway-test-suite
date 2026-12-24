// Runs once, when the database is created. The panel never uses the admin
// account; gts-panel can only reach the panel's own database.
db.getSiblingDB('gateway_testsuite').createUser({
  user: 'gts-panel',
  pwd: process.env.MONGO_PANEL_PASSWORD,
  roles: ['readWrite'],
});
