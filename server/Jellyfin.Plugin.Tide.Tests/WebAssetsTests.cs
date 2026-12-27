using Jellyfin.Plugin.Tide.Api;
using Jellyfin.Plugin.Tide.Injection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Xunit;

namespace Jellyfin.Plugin.Tide.Tests;

public class WebAssetsTests
{
    private static (IActionResult Result, string CacheControl) Get(string? v)
    {
        var http = new DefaultHttpContext();
        if (v is not null)
        {
            http.Request.QueryString = QueryString.Create("v", v);
        }

        var controller = new AssetController { ControllerContext = new ControllerContext { HttpContext = http } };
        return (controller.Js(), http.Response.Headers.CacheControl.ToString());
    }

    [Fact]
    public void VersionCarriesAContentHash() => Assert.Matches("^[0-9.]+-[0-9a-f]{12}$", WebAssets.Version);

    [Fact]
    public void CurrentVersionIsCachedForGood()
    {
        var (result, cache) = Get(WebAssets.Version);
        Assert.Contains("immutable", cache);
        Assert.Equal($"\"{WebAssets.Hash}\"", Assert.IsType<FileStreamResult>(result).EntityTag?.Tag.ToString());
    }

    [Theory]
    [InlineData(null)]
    [InlineData("0.8.3")]
    public void OtherVersionsRevalidate(string? v) => Assert.Equal("no-cache", Get(v).CacheControl);
}
