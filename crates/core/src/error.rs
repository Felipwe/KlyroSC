use crate::model::Source;

pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, Clone, thiserror::Error)]
pub enum Error {
    #[error("not found")]
    NotFound,
    #[error("{0}")]
    Invalid(&'static str),
    #[error("no playable version found")]
    Unplayable,
    #[error("{0:?} is not configured")]
    NotConfigured(Source),
    #[error("upstream failure: {0}")]
    Upstream(String),
}

impl From<reqwest::Error> for Error {
    fn from(error: reqwest::Error) -> Self {
        if error.status() == Some(reqwest::StatusCode::NOT_FOUND) {
            return Self::NotFound;
        }
        // Urls can carry client ids and signed tokens; keep them out of logs.
        Self::Upstream(error.without_url().to_string())
    }
}
