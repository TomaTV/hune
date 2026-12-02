//! The `hune://` scheme. For now it serves the interface files of
//! `hune-chrome` under `hune://chrome/`; everything else is a network error.

use std::future::{Future, ready};
use std::pin::Pin;

use servo::protocol_handler::{
    DoneChannel, FetchContext, HttpStatus, NetworkError, ProtocolHandler, Request,
    ResourceFetchTiming, Response, ResponseBody,
};

pub(crate) const SCHEME: &str = "hune";

pub(crate) struct HuneProtocol;

impl ProtocolHandler for HuneProtocol {
    fn load<'a>(
        &'a self,
        request: &'a mut Request,
        _done_chan: &mut DoneChannel,
        _context: &FetchContext,
    ) -> Pin<Box<dyn Future<Output = Response> + Send + 'a>> {
        let url = request.current_url();
        let asset = match url.host_str() {
            Some("chrome") => hune_chrome::get(url.path()),
            _ => None,
        };
        let response = match asset {
            Some(asset) => {
                let mut response =
                    Response::new(url, ResourceFetchTiming::new(request.timing_type()));
                *response.body.lock() = ResponseBody::Done(asset.bytes.to_vec());
                response.headers.insert(
                    http::header::CONTENT_TYPE,
                    http::HeaderValue::from_static(asset.mime),
                );
                response.status = HttpStatus::default();
                response
            }
            None => Response::network_error(NetworkError::ResourceLoadError(format!(
                "{SCHEME}: no such page"
            ))),
        };
        Box::pin(ready(response))
    }

    /// Lets the chrome page load its fonts and, later, `fetch()` its data.
    fn is_fetchable(&self) -> bool {
        true
    }
}
