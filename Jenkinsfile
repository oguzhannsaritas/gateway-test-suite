// Gateway-TestSuite triggers one build for each panel run.
// Leave SOURCE_DIR empty for jobs that check out their source from SCM.
def prepareWorkspace() {
  if (!params.SOURCE_DIR?.trim()) {
    checkout scm
  }
  sh '''#!/bin/sh
    set -eu
    if [ -n "${SOURCE_DIR:-}" ]; then
      test -f "$SOURCE_DIR/package-lock.json"
      rsync -a --delete \
        --exclude '.env*' --exclude '.git' --exclude 'node_modules' --exclude 'dist' \
        --exclude 'server/data' --exclude 'screenshots' --exclude 'videos' \
        --exclude 'test-results' --exclude 'playwright-report' --exclude 'e2e' \
        "$SOURCE_DIR/" ./
    fi
    rm -rf screenshots videos test-results playwright-report e2e
  '''
}

// The Docker agent ships the packages of its own version; other agents install them.
def linkShippedPackages() {
  sh '''#!/bin/sh
    set -eu
    shipped="${GTS_NODE_MODULES:-}"
    if [ -n "$shipped" ] && [ "$(cat "$shipped/.gts-lock" 2>/dev/null || true)" = "$(cksum package-lock.json | cut -d' ' -f1,2)" ]; then
      rm -rf node_modules
      ln -s "$shipped" node_modules
    fi
  '''
}

pipeline {
  agent none

  parameters {
    string(name: 'TEST_NAME', defaultValue: '', description: 'Çalıştırılacak senaryo adı')
    text(name: 'SCENARIO_B64', defaultValue: '', description: 'Uygulamanın gönderdiği koşu girdisi (UTF-8, base64)')
    string(name: 'RUN_ID', defaultValue: '', description: 'Gateway-TestSuite koşu kimliği')
    string(name: 'RUN_OWNER', defaultValue: '', description: 'Koşuyu başlatan kullanıcı')
    string(name: 'SOURCE_DIR', defaultValue: '', description: 'Uygulama kaynak klasörü; boş bırakılırsa SCM checkout kullanılır')
    choice(name: 'RUN_KIND', choices: ['browser', 'backend'], description: 'Koşu türü')
    string(name: 'BACKEND_CREDENTIAL_ID', defaultValue: '', description: 'Backend ortamının Jenkins Credentials kimliği')
  }

  environment {
    CI = 'true'
  }

  options {
    skipDefaultCheckout()
    timestamps()
    timeout(time: 30, unit: 'MINUTES')
    buildDiscarder(logRotator(numToKeepStr: '200', artifactNumToKeepStr: '50'))
  }

  stages {
    stage('Validate') {
      steps {
        script {
          if (!(params.TEST_NAME ==~ /[A-Za-z0-9._-]+/) || params.TEST_NAME in ['.', '..'] || !params.SCENARIO_B64?.trim()) {
            error('TEST_NAME veya SCENARIO_B64 geçersiz.')
          }
          if (params.RUN_KIND == 'backend' && params.BACKEND_CREDENTIAL_ID &&
              !(params.BACKEND_CREDENTIAL_ID ==~ /gts-backend-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/)) {
            error('BACKEND_CREDENTIAL_ID geçersiz.')
          }
          currentBuild.displayName = "#${env.BUILD_NUMBER} ${params.TEST_NAME}"
          currentBuild.description = "Gateway-TestSuite · ${params.RUN_OWNER ?: 'bilinmeyen kullanıcı'}"
        }
      }
    }

    stage('Browser') {
      when {
        beforeAgent true
        expression { params.RUN_KIND == 'browser' }
      }
      agent any
      steps {
        script {
          withEnv(['PATH+GTS=/usr/local/bin:/opt/homebrew/bin', 'SCENARIO_B64=']) {
            prepareWorkspace()
            linkShippedPackages()
            sh '''#!/bin/sh
              set -eu
              mkdir -p e2e
              lock_hash=$(cksum package-lock.json | cut -d' ' -f1,2)
              if [ ! -d node_modules ] || [ "$(cat node_modules/.gts-lock 2>/dev/null || true)" != "$lock_hash" ]; then
                npm ci --no-audit --no-fund >.jenkins-install.log 2>&1 || { cat .jenkins-install.log; exit 1; }
                npx playwright install chromium ffmpeg >>.jenkins-install.log 2>&1 || { cat .jenkins-install.log; exit 1; }
                echo "$lock_hash" > node_modules/.gts-lock
              fi
            '''
            writeFile file: "e2e/${params.TEST_NAME}.spec.js", text: params.SCENARIO_B64, encoding: 'Base64'
            sh 'npx playwright test "e2e/${TEST_NAME}.spec.js"'
          }
        }
      }
      post {
        always {
          archiveArtifacts artifacts: 'screenshots/**, videos/**, test-results/**', allowEmptyArchive: true
        }
      }
    }

    // Only where the Backend agent cannot read SOURCE_DIR itself, see README.
    stage('Package local Backend source') {
      when {
        beforeAgent true
        expression { params.RUN_KIND == 'backend' && params.SOURCE_DIR?.trim() && env.GTS_LOCAL_SOURCE_DIR }
      }
      agent { label 'built-in' }
      steps {
        dir('.gts-backend-source') {
          deleteDir()
          sh '''#!/bin/sh
            set -eu
            test -n "${GTS_LOCAL_SOURCE_DIR:-}" && test "$SOURCE_DIR" = "$GTS_LOCAL_SOURCE_DIR"
            COPYFILE_DISABLE=1 tar --exclude 'server/data' -cf source.tar -C "$SOURCE_DIR" \
              bin server shared package.json package-lock.json
          '''
          stash name: 'local-backend-source', includes: 'source.tar'
        }
      }
      post {
        cleanup {
          dir('.gts-backend-source') { deleteDir() }
        }
      }
    }

    stage('Backend') {
      when {
        beforeAgent true
        expression { params.RUN_KIND == 'backend' }
      }
      agent { label 'gateway-backend' }
      steps {
        script {
          withEnv(['PATH+GTS=/usr/local/bin:/opt/homebrew/bin', 'SCENARIO_B64=']) {
            deleteDir()
            if (params.SOURCE_DIR?.trim() && env.GTS_LOCAL_SOURCE_DIR) {
              unstash 'local-backend-source'
              sh 'tar -xf source.tar && unlink source.tar'
            } else {
              prepareWorkspace()
            }
            linkShippedPackages()
            sh '[ -d node_modules ] || npm ci --omit=dev --no-audit --no-fund'
            writeFile file: '.gts-backend-input.json', text: params.SCENARIO_B64, encoding: 'Base64'
            if (params.BACKEND_CREDENTIAL_ID) {
              withCredentials([string(credentialsId: params.BACKEND_CREDENTIAL_ID, variable: 'GTS_BACKEND_SECRETS')]) {
                sh 'node bin/jenkins-backend.mjs .gts-backend-input.json'
              }
            } else {
              sh 'node bin/jenkins-backend.mjs .gts-backend-input.json'
            }
          }
        }
      }
      post {
        always {
          archiveArtifacts artifacts: 'test-results/gateway-backend-result.json', allowEmptyArchive: true
        }
        cleanup {
          deleteDir()
        }
      }
    }
  }
}
