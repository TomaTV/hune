//! The `hune://` scheme. It serves the interface files of `hune-chrome`
//! under `hune://chrome/`, to the chrome webview only; everything else is a
//! network error. Requests to `hune://ipc/` from a webview are answered or
//! cancelled by its delegate first (`lib.rs`, `load_web_resource`); those
//! that belong to no webview (a service worker's, for instance) reach this
//! handler and get a network error like any unknown page.

use std::future::{Future, ready};
use std::pin::Pin;
use std::sync::{Arc, OnceLock};

use hune_core::ipc::{self, CHROME_HOST};
use servo::WebViewId;
use servo::protocol_handler::{
    DoneChannel, FetchContext, HttpStatus, NetworkError, ProtocolHandler, Request,
    ResourceFetchTiming, Response, ResponseBody,
};

pub(crate) use hune_core::ipc::SCHEME;

/// The interface's Content-Security-Policy. Only Hune's own files: scripts,
/// fonts and images from `hune://chrome`, commands to `hune://ipc`, nothing
/// remote, no plugins, frames, forms or `<base>`. No inline script and no
/// `eval`: the code lives in `.js` files. Inline styles are allowed: the
/// pages keep their CSS in a `<style>` element, CSS runs no code, and with
/// nothing else allowed to load, a style cannot send data anywhere.
/// `WebView::evaluate_javascript` (Rust to the chrome) is the embedder's,
/// not the page's: the policy does not apply to it.
pub(crate) const CONTENT_SECURITY_POLICY: &str = "default-src 'none'; \
    script-src hune://chrome; style-src hune://chrome 'unsafe-inline'; \
    font-src hune://chrome; img-src hune://chrome data:; \
    connect-src hune://ipc; base-uri 'none'; form-action 'none'; \
    frame-src 'none'; frame-ancestors 'none'; object-src 'none'";

/// The chrome webview (`None` without one), set by `Engine::new` right
/// after it builds the webviews. Shared with the network thread.
pub(crate) type ChromeId = Arc<OnceLock<Option<WebViewId>>>;

pub(crate) struct HuneProtocol {
    pub(crate) chrome: ChromeId,
}

impl ProtocolHandler for HuneProtocol {
    fn load<'a>(
        &'a self,
        request: &'a mut Request,
        _done_chan: &mut DoneChannel,
        _context: &FetchContext,
    ) -> Pin<Box<dyn Future<Output = Response> + Send + 'a>> {
        let url = request.current_url();
        // The chrome's first request can come before `Engine::new` has
        // recorded its id (Servo starts loading in `WebViewBuilder::build`):
        // wait for it, a few microseconds at most.
        let chrome = *self.chrome.wait();
        let caller = ipc::caller(request.target_webview_id, chrome);
        let host = url.host_str();
        let asset = if ipc::host_is(host, CHROME_HOST) && ipc::may_load(caller, host) {
            hune_chrome::get(url.path())
        } else {
            None
        };
        let response = match asset {
            Some(asset) => {
                let mut response =
                    Response::new(url, ResourceFetchTiming::new(request.timing_type()));
                *response.body.lock() = ResponseBody::Done(asset.bytes.to_vec());
                let headers = &mut response.headers;
                headers.insert(
                    http::header::CONTENT_TYPE,
                    http::HeaderValue::from_static(asset.mime),
                );
                headers.insert(
                    http::header::X_CONTENT_TYPE_OPTIONS,
                    http::HeaderValue::from_static("nosniff"),
                );
                headers.insert(
                    http::header::CONTENT_SECURITY_POLICY,
                    http::HeaderValue::from_static(CONTENT_SECURITY_POLICY),
                );
                response.status = HttpStatus::default();
                response
            }
            None => {
                if caller != ipc::Caller::Chrome {
                    eprintln!(
                        "{} a load of hune://{} from a page",
                        crate::SECURITY_LOG,
                        host.unwrap_or("")
                    );
                }
                Response::network_error(NetworkError::ResourceLoadError(format!(
                    "{SCHEME}: no such page"
                )))
            }
        };
        Box::pin(ready(response))
    }

    /// Lets the chrome page load its fonts and scripts and `fetch()` its
    /// commands.
    fn is_fetchable(&self) -> bool {
        true
    }

    /// A secure context, as `https:`: the chrome may use APIs restricted to
    /// secure contexts, and loading `hune://` from it is not mixed content.
    fn is_secure(&self) -> bool {
        true
    }
}
