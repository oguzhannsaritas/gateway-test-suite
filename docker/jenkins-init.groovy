// Prepares Jenkins at every start. Accounts, permissions and agents are only
// added when they are missing, so changes made in Jenkins itself stay. The
// security settings and the test job always follow the installed version. When
// anything fails Jenkins stops, because it could be open to everyone.
import hudson.model.ChoiceParameterDefinition
import hudson.model.Node
import hudson.model.ParametersDefinitionProperty
import hudson.model.StringParameterDefinition
import hudson.model.TextParameterDefinition
import hudson.model.User
import hudson.security.AuthorizationStrategy
import hudson.security.GlobalMatrixAuthorizationStrategy
import hudson.security.HudsonPrivateSecurityRealm
import hudson.security.csrf.DefaultCrumbIssuer
import hudson.slaves.DumbSlave
import hudson.slaves.JNLPLauncher
import hudson.util.Secret
import jenkins.install.InstallState
import jenkins.model.Jenkins
import jenkins.model.JenkinsLocationConfiguration
import jenkins.security.ApiTokenProperty
import jenkins.security.csp.impl.CspConfiguration
import org.jenkinsci.plugins.matrixauth.PermissionEntry
import org.jenkinsci.plugins.workflow.cps.CpsFlowDefinition
import org.jenkinsci.plugins.workflow.job.WorkflowJob

try {
  def setting = { name ->
    def value = System.getenv(name)
    if (!value) throw new IllegalStateException("${name} is empty. Run ./kur.sh.")
    value
  }
  def jenkins = Jenkins.get()

  // ── Accounts ────────────────────────────────────────────────────────────
  def realm = jenkins.securityRealm
  if (!(realm instanceof HudsonPrivateSecurityRealm)) {
    realm = new HudsonPrivateSecurityRealm(false)
    jenkins.securityRealm = realm
  }
  // The administrator's password follows docker/.env when it changes there, which
  // is also the way back in after a forgotten password.
  def password = setting('JENKINS_ADMIN_PASSWORD')
  def applied = new File(jenkins.rootDir, 'gateway-testsuite-admin')
  def missing = !User.getById('admin', false)?.getProperty(HudsonPrivateSecurityRealm.Details)
  if (missing || !applied.exists() || Secret.decrypt(applied.text)?.plainText != password) {
    realm.createAccount('admin', password)
    applied.text = Secret.fromString(password).encryptedValue
  }

  def panel = User.getById('gateway-panel', false)
  if (!panel?.getProperty(HudsonPrivateSecurityRealm.Details)) {
    panel = realm.createAccount('gateway-panel', UUID.randomUUID().toString() + UUID.randomUUID())
  }
  def token = setting('JENKINS_TOKEN')
  def tokens = panel.getProperty(ApiTokenProperty)
  if (!tokens.matchesPassword(token)) {
    tokens.tokenStore.revokeAllTokens()
    tokens.tokenStore.addFixedNewToken('panel', token, null)   // never expires
    panel.save()
  }

  // ── Permissions ─────────────────────────────────────────────────────────
  if (jenkins.authorizationStrategy instanceof AuthorizationStrategy.Unsecured) {
    jenkins.authorizationStrategy = new GlobalMatrixAuthorizationStrategy()
  }
  def permissions = jenkins.authorizationStrategy
  if (permissions instanceof GlobalMatrixAuthorizationStrategy) {
    permissions.add(Jenkins.ADMINISTER, PermissionEntry.user('admin'))
    [Jenkins.READ, hudson.model.Item.READ, hudson.model.Item.BUILD].each {
      permissions.add(it, PermissionEntry.user('gateway-panel'))
    }
  }

  // ── Security ────────────────────────────────────────────────────────────
  jenkins.crumbIssuer = jenkins.crumbIssuer ?: new DefaultCrumbIssuer(false)
  jenkins.slaveAgentPort = -1
  jenkins.numExecutors = 0   // tests run on the agents, never as Jenkins itself
  def csp = jenkins.getExtensionList(CspConfiguration)[0]
  csp.enforce = true
  csp.save()
  JenkinsLocationConfiguration.get().url = setting('JENKINS_ADDRESS')
  if (!jenkins.installState.isSetupComplete()) jenkins.installState = InstallState.INITIAL_SETUP_COMPLETED

  // ── Agents ──────────────────────────────────────────────────────────────
  [
    ['gateway-browser', Node.Mode.NORMAL, (System.getenv('BROWSER_EXECUTORS') ?: '1') as int],
    ['gateway-backend', Node.Mode.EXCLUSIVE, 1],
  ].each { name, mode, executors ->
    if (!jenkins.getNode(name)) {
      def launcher = new JNLPLauncher()
      launcher.webSocket = true
      def agent = new DumbSlave(name, '/home/node/agent', launcher)
      agent.labelString = name
      agent.mode = mode
      agent.numExecutors = executors
      jenkins.addNode(agent)
    }
    new File("/agent-keys/${name}/secret").text = jenkins.getComputer(name).jnlpMac
  }

  // ── Test job ────────────────────────────────────────────────────────────
  def job = jenkins.getItem('Gateway-TestSuite') ?: jenkins.createProject(WorkflowJob, 'Gateway-TestSuite')
  job.definition = new CpsFlowDefinition(new File('/usr/share/jenkins/Jenkinsfile').text, true)
  // Jenkins drops values for parameters it does not know, so these have to be
  // there before the first run. Keep them equal to the ones in the Jenkinsfile.
  job.removeProperty(ParametersDefinitionProperty)
  job.addProperty(new ParametersDefinitionProperty(
    new StringParameterDefinition('TEST_NAME', ''),
    new TextParameterDefinition('SCENARIO_B64', '', ''),
    new StringParameterDefinition('RUN_ID', ''),
    new StringParameterDefinition('RUN_OWNER', ''),
    new StringParameterDefinition('SOURCE_DIR', ''),
    new ChoiceParameterDefinition('RUN_KIND', ['browser', 'backend'] as String[], ''),
    new StringParameterDefinition('BACKEND_CREDENTIAL_ID', ''),
  ))
  job.save()
  jenkins.save()
} catch (Throwable problem) {
  problem.printStackTrace()
  Runtime.runtime.halt(1)
}
