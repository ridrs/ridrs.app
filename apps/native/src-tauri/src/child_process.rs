// SPDX-License-Identifier: AGPL-3.0-or-later

//! One child per work key, one cancellation handle per caller. Start and shutdown share
//! the same lock. Neither waiting for output nor notifying a page holds that lock.

use std::io::{BufRead, BufReader, Read};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

pub type Listener = Arc<dyn Fn(&'static str, &str) + Send + Sync>;

#[derive(Clone)]
pub struct Output {
    pub status: ExitStatus,
    pub out: String,
    pub err: String,
}

struct ChildState {
    process: Child,
    reaped: bool,
}

struct Run {
    key: Option<String>,
    child: Mutex<ChildState>,
    listeners: Mutex<Vec<(Option<String>, Listener)>>,
    result: Mutex<Option<Result<Output, String>>>,
    ended: Condvar,
}

impl Run {
    fn has(&self, id: &str) -> bool {
        self.listeners
            .lock()
            .unwrap()
            .iter()
            .any(|(caller, _)| caller.as_deref() == Some(id))
    }

    fn listen(&self, id: &str, listener: Listener) {
        self.listeners
            .lock()
            .unwrap()
            .push((Some(id.into()), listener));
    }

    fn read(&self, stream: &'static str, pipe: impl Read) -> String {
        let mut last = String::new();
        for line in BufReader::new(pipe).lines().map_while(Result::ok) {
            let listeners: Vec<_> = self
                .listeners
                .lock()
                .unwrap()
                .iter()
                .map(|(_, f)| f.clone())
                .collect();
            for listener in listeners {
                listener(stream, &line);
            }
            if !line.trim().is_empty() {
                last = line;
            }
        }
        last
    }

    fn result(&self) -> Result<Output, String> {
        let result = self.result.lock().unwrap();
        self.ended
            .wait_while(result, |r| r.is_none())
            .unwrap()
            .clone()
            .unwrap()
    }

    fn stop(&self) {
        let mut child = self.child.lock().unwrap_or_else(|e| e.into_inner());
        if child.reaped {
            return;
        }
        // A downloader can have an encoder holding the output pipes. The group is ours
        // until wait reaps its leader. Never signal an ID after that point.
        #[cfg(unix)]
        {
            use rustix::process::{kill_process_group, Pid, Signal};
            let _ = kill_process_group(Pid::from_child(&child.process), Signal::KILL);
        }
        let _ = child.process.kill();
        child.reaped = child.process.wait().is_ok();
    }
}

#[derive(Default)]
struct Registry {
    runs: Vec<Arc<Run>>,
    exiting: bool,
}

impl Registry {
    fn admit(&self, id: Option<&str>) -> Result<(), String> {
        if self.exiting {
            return Err("app is exiting".into());
        }
        if id.is_some_and(|id| self.runs.iter().any(|run| run.has(id))) {
            return Err("program caller already active".into());
        }
        Ok(())
    }

    fn find(&self, key: &str) -> Option<Arc<Run>> {
        self.runs
            .iter()
            .find(|r| r.key.as_deref() == Some(key))
            .cloned()
    }
}

#[derive(Default)]
pub struct Programs(Mutex<Registry>);

impl Programs {
    pub fn attach(
        &self,
        id: &str,
        key: &str,
        listener: Listener,
    ) -> Result<Option<Output>, String> {
        let registry = self.0.lock().unwrap();
        registry.admit(Some(id))?;
        let Some(run) = registry.find(key) else {
            return Ok(None);
        };
        run.listen(id, listener);
        drop(registry);
        run.result().map(Some)
    }

    pub fn run(
        &self,
        id: Option<&str>,
        key: Option<String>,
        listener: Listener,
        prepare: impl FnOnce() -> Result<Command, String>,
    ) -> Result<Output, String> {
        let mut registry = self.0.lock().unwrap();
        registry.admit(id)?;
        if let Some(run) = key.as_deref().and_then(|k| registry.find(k)) {
            run.listen(id.ok_or("missing caller")?, listener);
            drop(registry);
            return run.result();
        }
        let mut cmd = prepare()?;
        #[cfg(unix)]
        std::os::unix::process::CommandExt::process_group(&mut cmd, 0);
        let mut child = cmd
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| {
                format!(
                    "{} could not start: {e}",
                    cmd.get_program().to_string_lossy()
                )
            })?;
        let stdout = child.stdout.take().expect("piped stdout");
        let stderr = child.stderr.take().expect("piped stderr");
        let run = Arc::new(Run {
            key,
            child: Mutex::new(ChildState {
                process: child,
                reaped: false,
            }),
            listeners: Mutex::new(vec![(id.map(str::to_owned), listener)]),
            result: Mutex::new(None),
            ended: Condvar::new(),
        });
        registry.runs.push(run.clone());
        drop(registry);

        let errors = run.clone();
        let err = std::thread::spawn(move || errors.read("err", stderr));
        let out = run.read("out", stdout);
        let err = err.join().unwrap_or_default();
        // Both pipes can reach EOF long before the program exits. Release the handle
        // between polls so cancellation and app exit can still reach it.
        loop {
            let mut registry = self.0.lock().unwrap();
            let status = run.child.lock().unwrap().process.try_wait();
            let result = match status {
                Ok(None) => {
                    drop(registry);
                    std::thread::sleep(Duration::from_millis(20));
                    continue;
                }
                Ok(Some(status)) => Ok(Output { status, out, err }),
                Err(error) => {
                    run.stop();
                    Err(error.to_string())
                }
            };
            registry.runs.retain(|entry| !Arc::ptr_eq(entry, &run));
            *run.result.lock().unwrap() = Some(result.clone());
            run.ended.notify_all();
            return result;
        }
    }

    pub fn cancel(&self, id: &str) {
        let registry = self.0.lock().unwrap();
        if let Some(run) = registry.runs.iter().find(|r| r.has(id)) {
            run.stop();
        }
    }

    pub fn end_all(&self) {
        let mut registry = self.0.lock().unwrap();
        registry.exiting = true;
        for run in &registry.runs {
            run.stop();
        }
    }

    #[cfg(test)]
    pub fn count(&self) -> usize {
        self.0.lock().unwrap().runs.len()
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Instant;

    #[test]
    fn both_pages_collect_the_same_final_interpolation_report() {
        let jobs = Arc::new(Programs::default());
        let target = || Some("ride/stretch-600-610-x2.mp4".to_owned());
        let (ready, waiting) = mpsc::channel();
        let (release, gate) = mpsc::channel();
        let gate = Mutex::new(gate);
        let before = jobs.clone();
        let first = std::thread::spawn(move || {
            let listener: Listener = Arc::new(move |_, line| {
                if line.contains("progress") {
                    ready.send(()).unwrap();
                    gate.lock()
                        .unwrap()
                        .recv_timeout(Duration::from_secs(5))
                        .unwrap();
                }
            });
            before.run(Some("first"), target(), listener, || {
                let mut cmd = Command::new("sh");
                cmd.args([
                    "-c",
                    r#"echo '{"progress":0.5}'; echo '{"from":600,"to":610}'"#,
                ]);
                Ok(cmd)
            })
        });
        waiting.recv_timeout(Duration::from_secs(5)).unwrap();
        let after = jobs.clone();
        let second = std::thread::spawn(move || {
            after.run(Some("second"), target(), Arc::new(|_, _| {}), || {
                Err("a second writer was started".into())
            })
        });
        let until = Instant::now() + Duration::from_secs(3);
        while !jobs.0.lock().unwrap().runs.iter().any(|r| r.has("second")) {
            assert!(Instant::now() < until);
            std::thread::sleep(Duration::from_millis(5));
        }
        assert_eq!(jobs.count(), 1);
        release.send(()).unwrap();
        for page in [first, second] {
            let result = page.join().unwrap().unwrap();
            assert!(result.status.success());
            assert_eq!(result.out, r#"{"from":600,"to":610}"#);
        }
        assert_eq!(jobs.count(), 0);
    }
}
